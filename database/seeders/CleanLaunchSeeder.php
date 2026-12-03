<?php

namespace Database\Seeders;

use App\Support\SimtaTableSchema;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;

class CleanLaunchSeeder extends Seeder
{
    /**
     * Tables emptied completely during clean launch reset.
     *
     * @var array<int, string>
     */
    private const TABLES_TO_RESET = [
        'student_credentials',
        'thesis_titles',
        'thesis_consultations',
        'thesis_repositories',
        'bookings',
        'admin_documents',
        'admin_templates',
        'simta_realtime_events',
    ];

    /**
     * admin_cms categories preserved across clean-launch resets (staff profiles, credentials, system settings).
     *
     * @var array<int, string>
     */
    private const PRESERVED_CMS_CATEGORIES = [
        'user_profile_meta',
        'account_credential',
        'system_settings',
        'system_settings_min_bimbingan',
    ];

    /**
     * Run the clean-launch reset & master data import.
     */
    public function run(): void
    {
        $cleanPath = database_path('exports/supabase-clean-launch-snapshot.json');
        $fallbackPath = database_path('exports/supabase-snapshot.json');

        $targetPath = File::exists($cleanPath) ? $cleanPath : $fallbackPath;

        if (! File::exists($targetPath)) {
            $this->command?->warn(
                "No snapshot file found at [{$cleanPath}] or [{$fallbackPath}]. Resetting active trial tables only."
            );

            $counts = self::resetLiveDatabaseToDefault();

            foreach ($counts as $table => $count) {
                $this->command?->info("Cleaned [{$table}]: {$count} rows cleared.");
            }

            return;
        }

        $counts = $this->seedCleanFromPath($targetPath);

        foreach ($counts as $table => $count) {
            $this->command?->info("Clean-launch [{$table}]: {$count} rows.");
        }
    }

    /**
     * Reset all live trial/testing tables and test student credentials back to clean launch defaults
     * while preserving official advisors, student-advisor assignments, kaprodi/staff accounts, and settings.
     *
     * @return array<string, int>
     */
    public static function resetLiveDatabaseToDefault(): array
    {
        $clearedCounts = [];

        foreach (self::TABLES_TO_RESET as $table) {
            if (Schema::hasTable($table)) {
                $clearedCounts[$table] = DB::table($table)->delete();
            }
        }

        if (Schema::hasTable('profiles')) {
            $clearedCounts['profiles_mahasiswa'] = DB::table('profiles')
                ->where('role', 'mahasiswa')
                ->delete();
        }

        if (Schema::hasTable('student_advisors')) {
            $saUpdates = ['judul_ta' => null];
            if (Schema::hasColumn('student_advisors', 'is_verified')) {
                $saUpdates['is_verified'] = false;
            }
            if (Schema::hasColumn('student_advisors', 'no_hp')) {
                $saUpdates['no_hp'] = null;
            }
            $clearedCounts['student_advisors_reset'] = DB::table('student_advisors')->update($saUpdates);
        }

        if (Schema::hasTable('admin_cms')) {
            $advisorNips = Schema::hasTable('advisors')
                ? DB::table('advisors')->pluck('nip')->filter()->map(static fn (mixed $nip): string => trim((string) $nip))->all()
                : [];
            $staffNips = Schema::hasTable('profiles')
                ? DB::table('profiles')
                    ->where('role', '!=', 'mahasiswa')
                    ->get(['nip', 'nim'])
                    ->flatMap(static fn (object $row): array => [$row->nip ?? null, $row->nim ?? null])
                    ->filter()
                    ->map(static fn (mixed $val): string => trim((string) $val))
                    ->all()
                : [];
            $studentNims = Schema::hasTable('student_advisors')
                ? DB::table('student_advisors')->pluck('student_nim')->filter()->map(static fn (mixed $nim): string => trim((string) $nim))->all()
                : [];

            $cmsCleared = 0;

            $cmsCleared += DB::table('admin_cms')
                ->where(function ($query): void {
                    $query->whereNotIn('kategori', self::PRESERVED_CMS_CATEGORIES)
                        ->orWhereNull('kategori')
                        ->orWhere('id', 'like', 'student-profile-%')
                        ->orWhere('id', 'like', 'simta_read_notif_ids_%')
                        ->orWhere('id', 'like', 'notif-read-%')
                        ->orWhere('id', 'like', 'system-activity-%')
                        ->orWhereIn('id', [
                            'system-activity-logs',
                            'system_defense_schedules',
                            'system_dismissed_auto_schedules',
                        ]);
                })
                ->delete();

            $existingCreds = DB::table('admin_cms')
                ->where(function ($query): void {
                    $query->where('kategori', 'account_credential')
                        ->orWhere('id', 'like', 'auth-cred-%');
                })
                ->get(['id', 'judul']);

            foreach ($existingCreds as $credRow) {
                $ident = trim((string) ($credRow->judul ?? preg_replace('/^auth-cred-/', '', (string) $credRow->id)));

                if (! self::isStaffIdentifier($ident, $advisorNips, $staffNips, $studentNims)) {
                    $cmsCleared += DB::table('admin_cms')->where('id', $credRow->id)->delete();
                }
            }

            $clearedCounts['admin_cms'] = $cmsCleared;
        }

        try {
            $repoDisk = Storage::disk('public');
            if ($repoDisk->exists('repository-docs')) {
                $repoFiles = $repoDisk->allFiles('repository-docs');
                if (count($repoFiles) > 0) {
                    $repoDisk->delete($repoFiles);
                }
            }
        } catch (\Throwable) {
            // Ignore filesystem storage cleanup errors in restricted environments
        }

        foreach (SimtaTableSchema::QUERYABLE_TABLES as $table) {
            SimtaTableSchema::invalidateTableCache($table);
        }

        return $clearedCounts;
    }

    /**
     * Load either a clean-launch or full snapshot JSON, reset student/test tables, and seed master records.
     *
     * @return array<string, int>
     */
    public function seedCleanFromPath(string $snapshotPath): array
    {
        if (! File::exists($snapshotPath)) {
            return [];
        }

        $decoded = json_decode(File::get($snapshotPath), true);

        if (! is_array($decoded)) {
            throw new \RuntimeException("Invalid JSON snapshot file at [{$snapshotPath}].");
        }

        return $this->seedCleanFromPayload($decoded);
    }

    /**
     * Reset student testing data in the database and re-seed preserved master/staff records.
     *
     * @param  array<string, mixed>  $snapshot
     * @return array<string, int>
     */
    public function seedCleanFromPayload(array $snapshot): array
    {
        $cleanPayload = $this->filterCleanPayload($snapshot);

        self::resetLiveDatabaseToDefault();

        $seeder = new SupabaseExportSeeder;

        return $seeder->seedFromPayload($cleanPayload);
    }

    /**
     * Filter a full snapshot array down to preserved master/staff records and cleared student test fields.
     *
     * @param  array<string, mixed>  $snapshot
     * @return array<string, mixed>
     */
    private function filterCleanPayload(array $snapshot): array
    {
        $tables = is_array($snapshot['tables'] ?? null) ? $snapshot['tables'] : [];

        $advisors = is_array($tables['advisors'] ?? null) ? $tables['advisors'] : [];
        $rawProfiles = is_array($tables['profiles'] ?? null) ? $tables['profiles'] : [];
        $rawStudentAdvisors = is_array($tables['student_advisors'] ?? null) ? $tables['student_advisors'] : [];
        $rawAdminCms = is_array($tables['admin_cms'] ?? null) ? $tables['admin_cms'] : [];

        $staffProfiles = array_values(array_filter(
            $rawProfiles,
            static fn (mixed $profile): bool => is_array($profile)
                && strtolower((string) ($profile['role'] ?? '')) !== 'mahasiswa'
        ));

        $advisorNips = array_values(array_filter(array_map(
            static fn (mixed $advisor): string => is_array($advisor) ? trim((string) ($advisor['nip'] ?? '')) : '',
            $advisors
        )));

        $staffNips = [];
        foreach ($staffProfiles as $profile) {
            foreach (['nip', 'nim'] as $field) {
                $val = trim((string) ($profile[$field] ?? ''));
                if ($val !== '') {
                    $staffNips[] = $val;
                }
            }
        }

        $studentNims = array_values(array_filter(array_map(
            static fn (mixed $sa): string => is_array($sa) ? trim((string) ($sa['student_nim'] ?? '')) : '',
            $rawStudentAdvisors
        )));

        $cleanStudentAdvisors = array_map(static function (mixed $sa): mixed {
            if (! is_array($sa)) {
                return $sa;
            }

            $sa['judul_ta'] = null;
            if (array_key_exists('is_verified', $sa)) {
                $sa['is_verified'] = false;
            }
            if (array_key_exists('no_hp', $sa)) {
                $sa['no_hp'] = null;
            }

            return $sa;
        }, $rawStudentAdvisors);

        $cleanAdminCms = array_values(array_filter(
            $rawAdminCms,
            static function (mixed $row) use ($advisorNips, $staffNips, $studentNims): bool {
                if (! is_array($row)) {
                    return false;
                }

                $id = trim((string) ($row['id'] ?? ''));
                $kategori = trim((string) ($row['kategori'] ?? ''));

                if (! in_array($kategori, self::PRESERVED_CMS_CATEGORIES, true)) {
                    return false;
                }

                if (
                    str_starts_with($id, 'student-profile-')
                    || str_starts_with($id, 'simta_read_notif_ids_')
                    || str_starts_with($id, 'notif-read-')
                    || str_starts_with($id, 'system-activity-')
                    || $id === 'system-activity-logs'
                    || $id === 'system_defense_schedules'
                    || $id === 'system_dismissed_auto_schedules'
                ) {
                    return false;
                }

                if ($kategori === 'account_credential' || str_starts_with($id, 'auth-cred-')) {
                    $ident = trim((string) ($row['judul'] ?? preg_replace('/^auth-cred-/', '', $id)));

                    return self::isStaffIdentifier($ident, $advisorNips, $staffNips, $studentNims);
                }

                return true;
            }
        ));

        return [
            'exportedAt' => $snapshot['exportedAt'] ?? null,
            'supabaseUrl' => $snapshot['supabaseUrl'] ?? null,
            'tables' => [
                'profiles' => $staffProfiles,
                'advisors' => $advisors,
                'student_advisors' => $cleanStudentAdvisors,
                'thesis_titles' => [],
                'thesis_consultations' => [],
                'thesis_repositories' => [],
                'bookings' => [],
                'admin_cms' => $cleanAdminCms,
                'admin_documents' => [],
                'admin_templates' => [],
                'student_credentials' => [],
            ],
            'studentCredentialsRpcStatus' => [],
        ];
    }

    /**
     * Determine whether an account_credential identifier belongs to an admin or lecturer rather than a student.
     *
     * @param  array<int, string>  $advisorNips
     * @param  array<int, string>  $staffNips
     * @param  array<int, string>  $studentNims
     */
    private static function isStaffIdentifier(string $ident, array $advisorNips, array $staffNips, array $studentNims): bool
    {
        if ($ident === '') {
            return false;
        }

        if (strtolower($ident) === 'admin') {
            return true;
        }

        if (in_array($ident, $advisorNips, true) || in_array($ident, $staffNips, true)) {
            return true;
        }

        if (in_array($ident, $studentNims, true)) {
            return false;
        }

        return preg_match('/^\d{18}$/', $ident) === 1;
    }
}
