<?php

use App\Support\SimtaTableSchema;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Selectively clean unactivated student backfill metadata without modifying already-activated accounts.
     */
    public function up(): void
    {
        $activatedNims = $this->resolveActivatedStudentNims();
        $activatedLookup = array_fill_keys($activatedNims, true);

        if (Schema::hasTable('admin_cms')) {
            $profileMetaRows = DB::table('admin_cms')
                ->where(function ($query): void {
                    $query->where('kategori', 'student_profile_meta')
                        ->orWhere('id', 'like', 'student-profile-%');
                })
                ->get(['id', 'judul', 'isi']);

            foreach ($profileMetaRows as $row) {
                $parsed = is_string($row->isi) ? json_decode($row->isi, true) : (array) $row->isi;
                $nim = trim((string) (
                    (is_array($parsed) ? ($parsed['nim'] ?? null) : null)
                    ?? $row->judul
                    ?? preg_replace('/^student-profile-/', '', (string) $row->id)
                ));

                if ($nim === '') {
                    continue;
                }

                if (! isset($activatedLookup[$nim])) {
                    DB::table('admin_cms')->where('id', $row->id)->delete();

                    continue;
                }

                if (is_array($parsed) && empty($parsed['hasPassword'])) {
                    $parsed['hasPassword'] = true;
                    if (! isset($parsed['isProfileCompleted'])) {
                        $parsed['isProfileCompleted'] = true;
                    }

                    DB::table('admin_cms')
                        ->where('id', $row->id)
                        ->update([
                            'isi' => json_encode($parsed, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                        ]);
                }
            }
        }

        if (Schema::hasTable('student_credentials')) {
            $unactivatedCredQuery = DB::table('student_credentials')
                ->where(function ($query): void {
                    $query->where('has_password', false)
                        ->orWhereNull('has_password');
                })
                ->where(function ($query): void {
                    $query->whereNull('password_hash')
                        ->orWhere('password_hash', '');
                });

            if (Schema::hasColumn('student_credentials', 'is_profile_completed')) {
                $unactivatedCredQuery->where('is_profile_completed', true)
                    ->update(['is_profile_completed' => false]);
            }
        }

        if (Schema::hasTable('profiles')) {
            $hasProfileCompletedCol = Schema::hasColumn('profiles', 'is_profile_completed');
            $hasReqPwCol = Schema::hasColumn('profiles', 'requires_password_change');

            if ($hasProfileCompletedCol || $hasReqPwCol) {
                $studentProfiles = DB::table('profiles')
                    ->where('role', 'mahasiswa')
                    ->get(['id', 'nim', 'nip']);

                foreach ($studentProfiles as $profileRow) {
                    $nim = trim((string) ($profileRow->nim ?? $profileRow->nip ?? ''));
                    if ($nim === '' || isset($activatedLookup[$nim])) {
                        continue;
                    }

                    $updates = [];
                    if ($hasProfileCompletedCol) {
                        $updates['is_profile_completed'] = false;
                    }
                    if ($hasReqPwCol) {
                        $updates['requires_password_change'] = true;
                    }

                    if ($updates !== []) {
                        DB::table('profiles')->where('id', $profileRow->id)->update($updates);
                    }
                }
            }
        }

        if (Schema::hasTable('student_advisors') && Schema::hasColumn('student_advisors', 'no_hp')) {
            $saRows = DB::table('student_advisors')
                ->whereNotNull('no_hp')
                ->where('no_hp', '!=', '')
                ->get(['student_nim']);

            foreach ($saRows as $saRow) {
                $nim = trim((string) ($saRow->student_nim ?? ''));
                if ($nim === '' || isset($activatedLookup[$nim])) {
                    continue;
                }

                DB::table('student_advisors')
                    ->where('student_nim', $nim)
                    ->update(['no_hp' => null]);
            }
        }

        SimtaTableSchema::invalidateTableCache('admin_cms');
        SimtaTableSchema::invalidateTableCache('profiles');
        SimtaTableSchema::invalidateTableCache('student_advisors');
    }

    /**
     * Collect normalized NIMs of students who have already set a custom password.
     *
     * @return array<int, string>
     */
    private function resolveActivatedStudentNims(): array
    {
        $activated = [];

        if (Schema::hasTable('student_credentials')) {
            $credRows = DB::table('student_credentials')
                ->where(function ($query): void {
                    $query->where('has_password', true)
                        ->orWhere(function ($sub): void {
                            $sub->whereNotNull('password_hash')
                                ->where('password_hash', '!=', '');
                        });
                })
                ->pluck('nim');

            foreach ($credRows as $nimVal) {
                $nim = trim((string) $nimVal);
                if ($nim !== '') {
                    $activated[$nim] = true;
                }
            }
        }

        if (Schema::hasTable('admin_cms')) {
            $cmsCreds = DB::table('admin_cms')
                ->where(function ($query): void {
                    $query->where('kategori', 'account_credential')
                        ->orWhere('id', 'like', 'auth-cred-%');
                })
                ->get(['id', 'judul', 'isi']);

            foreach ($cmsCreds as $cmsRow) {
                $parsed = is_string($cmsRow->isi) ? json_decode($cmsRow->isi, true) : (array) $cmsRow->isi;
                if (! is_array($parsed)) {
                    continue;
                }

                $role = strtolower(trim((string) ($parsed['role'] ?? '')));
                $hasPwHash = trim((string) ($parsed['password_hash'] ?? '')) !== '';
                $requiresPwChange = ! empty($parsed['requires_password_change']);

                if ($role !== 'mahasiswa' || ! $hasPwHash || $requiresPwChange) {
                    continue;
                }

                $nim = trim((string) (
                    $parsed['identifier']
                    ?? $cmsRow->judul
                    ?? preg_replace('/^auth-cred-/', '', (string) $cmsRow->id)
                ));

                if ($nim !== '') {
                    $activated[$nim] = true;
                }
            }
        }

        return array_keys($activated);
    }

    /**
     * Backfill cleanup migration is intentionally one-way.
     */
    public function down(): void {}
};

