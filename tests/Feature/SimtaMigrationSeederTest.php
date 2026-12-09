<?php

namespace Tests\Feature;

use Database\Seeders\CleanLaunchSeeder;
use Database\Seeders\SupabaseExportSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class SimtaMigrationSeederTest extends TestCase
{
    use RefreshDatabase;

    /**
     * Ensure migration creates every SIMTA table and expected dynamic column.
     */
    public function test_simta_migration_creates_all_expected_tables_and_columns(): void
    {
        $expectedTables = [
            'profiles' => ['id', 'department_id', 'nim', 'nip', 'role', 'link_wa_group'],
            'advisors' => ['nip', 'nama', 'keahlian', 'kuota_dospem1', 'kuota_dospem2'],
            'student_advisors' => ['student_nim', 'dospem1_nip', 'dospem2_nip', 'judul_ta'],
            'thesis_titles' => ['id', 'judul_processed', 'skor_kemiripan_terakhir', 'jadwal_sidang'],
            'thesis_consultations' => ['id', 'mhs_nim', 'dosen_nip', 'metode', 'jenis_revisi'],
            'thesis_repositories' => ['id', 'mhs_nim', 'kata_kunci', 'file_url', 'status'],
            'bookings' => ['id', 'mhs_nim', 'ruangan', 'tanggal', 'status'],
            'admin_cms' => ['id', 'kategori', 'isi', 'status'],
            'admin_documents' => ['id', 'nama', 'file_url', 'tanggal_upload'],
            'admin_templates' => ['id', 'nama', 'file_url', 'ukuran'],
            'student_credentials' => ['nim', 'password_hash', 'is_profile_completed', 'has_password'],
        ];

        foreach ($expectedTables as $table => $columns) {
            $this->assertTrue(Schema::hasTable($table), "Missing expected table [{$table}].");

            foreach ($columns as $column) {
                $this->assertTrue(
                    Schema::hasColumn($table, $column),
                    "Missing expected column [{$table}.{$column}]."
                );
            }
        }
    }

    /**
     * Ensure SupabaseExportSeeder imports snapshot rows idempotently without wiping existing hashes.
     */
    public function test_supabase_export_seeder_imports_snapshot_and_preserves_existing_hashes(): void
    {
        $tempPath = sys_get_temp_dir().DIRECTORY_SEPARATOR.'simta_snapshot_'.uniqid('', true).'.json';

        $payload = [
            'exportedAt' => '2026-11-28T12:00:00Z',
            'tables' => [
                'profiles' => [
                    [
                        'id' => 'profile-1',
                        'department_id' => 'dept-mi',
                        'nama' => 'Test Kaprodi',
                        'email' => 'kaprodi@example.test',
                        'nim' => '198410012009121005',
                        'nip' => '198410012009121005',
                        'role' => 'kaprodi',
                        'created_at' => '2026-10-20T04:06:03.123456+00:00',
                        'updated_at' => '2026-10-28T09:51:10Z',
                    ],
                ],
                'advisors' => [
                    [
                        'id' => 'adv-1',
                        'nip' => '198410012009121005',
                        'nama' => 'Dr. Abdiansah',
                        'keahlian' => ['AI', 'NLP'],
                        'kuota_dospem1' => 10,
                        'kuota_dospem2' => 12,
                        'status' => 'Aktif',
                    ],
                ],
                'thesis_titles' => [
                    [
                        'id' => 'title-1',
                        'mhs_nim' => '09010282428031',
                        'judul' => 'Rancang Bangun SIMONITA',
                        'judul_processed' => 'rancang bangun simonita',
                        'dospem_confirmed' => true,
                        'jadwal_sidang' => ['ruang' => 'A101', 'jam' => '09:00'],
                        'tanggal_lulus' => '2026-11-28T00:00:00Z',
                    ],
                ],
                'admin_cms' => [
                    [
                        'id' => 'cms-1',
                        'kategori' => 'system_settings',
                        'judul' => 'Maintenance',
                        'isi' => ['enabled' => false],
                        'status' => 'Published',
                    ],
                ],
            ],
            'studentCredentialsRpcStatus' => [
                [
                    'nim' => '09010282428031',
                    'has_password' => true,
                    'is_profile_completed' => true,
                    'nama' => 'Mahasiswa Uji',
                    'no_hp' => '08123456789',
                    'kelas' => 'MI 5A',
                    'prodi' => 'D3 Manajemen Informatika',
                ],
            ],
        ];

        File::put($tempPath, json_encode($payload, JSON_THROW_ON_ERROR));

        try {
            $seeder = new SupabaseExportSeeder;
            $counts = $seeder->seedFromPath($tempPath);

            $this->assertSame(1, $counts['profiles']);
            $this->assertSame(1, $counts['advisors']);
            $this->assertSame(1, $counts['thesis_titles']);
            $this->assertSame(1, $counts['admin_cms']);
            $this->assertSame(1, $counts['student_credentials']);

            $advisor = DB::table('advisors')->where('nip', '198410012009121005')->first();
            $this->assertNotNull($advisor);
            $this->assertSame('["AI","NLP"]', $advisor->keahlian);

            $title = DB::table('thesis_titles')->where('id', 'title-1')->first();
            $this->assertNotNull($title);
            $this->assertSame('2026-11-28', $title->tanggal_lulus);

            DB::table('student_credentials')
                ->where('nim', '09010282428031')
                ->update(['password_hash' => '$2y$10$preserved_hash']);

            $seeder->seedFromPath($tempPath);

            $credential = DB::table('student_credentials')->where('nim', '09010282428031')->first();
            $this->assertNotNull($credential);
            $this->assertSame('$2y$10$preserved_hash', $credential->password_hash);
            $this->assertSame(1, (int) $credential->has_password);
        } finally {
            File::delete($tempPath);
        }
    }

    /**
     * Ensure seeding skips cleanly without failing if no snapshot file exists yet.
     */
    public function test_supabase_export_seeder_handles_missing_snapshot_gracefully(): void
    {
        $seeder = new SupabaseExportSeeder;
        $result = $seeder->seedFromPath(sys_get_temp_dir().DIRECTORY_SEPARATOR.'nonexistent_simta_'.uniqid('', true).'.json');

        $this->assertSame([], $result);
    }

    /**
     * Ensure CleanLaunchSeeder wipes student accounts, titles, consultations, and test logs
     * while preserving advisors, advisor-student mappings, kaprodi profiles, and staff credentials.
     */
    public function test_clean_launch_seeder_resets_student_testing_data_while_preserving_master_and_staff(): void
    {
        $tempPath = sys_get_temp_dir().DIRECTORY_SEPARATOR.'simta_clean_'.uniqid('', true).'.json';

        $fullPayload = [
            'exportedAt' => '2026-11-28T12:00:00Z',
            'tables' => [
                'profiles' => [
                    [
                        'id' => 'kaprodi-1',
                        'nama' => 'Dr. Abdiansah',
                        'nim' => '198410012009121005',
                        'nip' => '198410012009121005',
                        'role' => 'kaprodi',
                    ],
                    [
                        'id' => 'mhs-probe',
                        'nama' => 'PROBE VERIFIKASI',
                        'nim' => 'PROBE0001',
                        'role' => 'mahasiswa',
                    ],
                ],
                'advisors' => [
                    [
                        'id' => 'adv-1',
                        'nip' => '198410012009121005',
                        'nama' => 'Dr. Abdiansah',
                        'status' => 'Aktif',
                    ],
                ],
                'student_advisors' => [
                    [
                        'student_nim' => '09010282428031',
                        'student_nama' => 'Muhammad Rizky',
                        'dospem1_nip' => '198410012009121005',
                        'dospem2_nip' => '199306042024062006',
                        'judul_ta' => 'Judul Testing Lama',
                        'status_pembagian' => 'Ditetapkan',
                        'is_verified' => true,
                    ],
                ],
                'thesis_titles' => [
                    [
                        'id' => 'title-test-1',
                        'mhs_nim' => '09010282428031',
                        'judul' => 'Judul Testing',
                    ],
                ],
                'thesis_consultations' => [
                    [
                        'id' => 'consult-test-1',
                        'mhs_nim' => '09010282428031',
                        'bab_topik' => 'Bab 1 Uji',
                    ],
                ],
                'admin_templates' => [
                    [
                        'id' => 'tpl-test-1',
                        'nama' => 'hanya sebagai contoh',
                        'jenis' => 'Formulir',
                        'status' => 'aktif',
                    ],
                ],
                'admin_documents' => [
                    [
                        'id' => 'doc-test-1',
                        'nama' => 'dokumen contoh',
                        'jenis' => 'Panduan',
                        'status' => 'aktif',
                    ],
                ],
                'admin_cms' => [
                    [
                        'id' => 'auth-cred-admin',
                        'kategori' => 'account_credential',
                        'judul' => 'admin',
                        'isi' => '{"password":"secret"}',
                    ],
                    [
                        'id' => 'auth-cred-199306042024062006',
                        'kategori' => 'account_credential',
                        'judul' => '199306042024062006',
                        'isi' => '{"password":"secret"}',
                    ],
                    [
                        'id' => 'auth-cred-09010282428031',
                        'kategori' => 'account_credential',
                        'judul' => '09010282428031',
                        'isi' => '{"password":"secret"}',
                    ],
                    [
                        'id' => 'student-profile-09010282428031',
                        'kategori' => 'student_profile_meta',
                        'judul' => '09010282428031',
                        'isi' => '{}',
                    ],
                    [
                        'id' => 'user-profile-kaprodi-198410012009121005',
                        'kategori' => 'user_profile_meta',
                        'judul' => '198410012009121005',
                        'isi' => '{}',
                    ],
                    [
                        'id' => 'system_defense_schedules',
                        'kategori' => 'system_defense_schedules',
                        'judul' => 'Jadwal Uji',
                        'isi' => '[{"id":"sch-test"}]',
                    ],
                    [
                        'id' => 'system_dismissed_auto_schedules',
                        'kategori' => 'system_defense_schedules',
                        'judul' => 'Dismissed',
                        'isi' => '["09010282428031"]',
                    ],
                    [
                        'id' => 'cms-test-1',
                        'kategori' => 'Beranda',
                        'judul' => 'Konten Contoh',
                        'isi' => 'Percobaan',
                    ],
                    [
                        'id' => 'system-activity-logs',
                        'kategori' => 'system_activity_logs',
                        'judul' => 'Logs',
                        'isi' => '[]',
                    ],
                    [
                        'id' => 'simta_read_notif_ids_user-mhs-test',
                        'kategori' => 'notification_read_ids',
                        'judul' => 'Read Notif',
                        'isi' => '[]',
                    ],
                ],
            ],
            'studentCredentialsRpcStatus' => [
                [
                    'nim' => '09010282428031',
                    'has_password' => true,
                    'is_profile_completed' => true,
                ],
            ],
        ];

        File::put($tempPath, json_encode($fullPayload, JSON_THROW_ON_ERROR));

        try {
            // Seed full snapshot first to ensure CleanLaunchSeeder clears previously imported test data.
            (new SupabaseExportSeeder)->seedFromPath($tempPath);
            $this->assertSame(1, DB::table('thesis_titles')->count());
            $this->assertSame(1, DB::table('thesis_consultations')->count());
            $this->assertSame(1, DB::table('student_credentials')->count());

            $counts = (new CleanLaunchSeeder)->seedCleanFromPath($tempPath);

            $this->assertSame(1, $counts['profiles']);
            $this->assertSame(1, $counts['advisors']);
            $this->assertSame(1, $counts['student_advisors']);
            $this->assertSame(0, $counts['thesis_titles']);
            $this->assertSame(0, $counts['thesis_consultations']);
            $this->assertSame(0, $counts['student_credentials']);

            $this->assertSame(0, DB::table('thesis_titles')->count());
            $this->assertSame(0, DB::table('thesis_consultations')->count());
            $this->assertSame(0, DB::table('admin_templates')->count());
            $this->assertSame(0, DB::table('admin_documents')->count());
            $this->assertSame(0, DB::table('student_credentials')->count());
            $this->assertNull(DB::table('profiles')->where('id', 'mhs-probe')->first());
            $this->assertNotNull(DB::table('profiles')->where('id', 'kaprodi-1')->first());

            $studentAdvisor = DB::table('student_advisors')->where('student_nim', '09010282428031')->first();
            $this->assertNotNull($studentAdvisor);
            $this->assertNull($studentAdvisor->judul_ta);
            $this->assertSame(0, (int) $studentAdvisor->is_verified);

            $cmsIds = DB::table('admin_cms')->pluck('id')->all();
            sort($cmsIds);
            $this->assertSame([
                'auth-cred-199306042024062006',
                'auth-cred-admin',
                'user-profile-kaprodi-198410012009121005',
            ], $cmsIds);

            // Re-seed full snapshot + insert realtime event, then verify standalone DB reset works without snapshot file.
            (new SupabaseExportSeeder)->seedFromPath($tempPath);
            DB::table('simta_realtime_events')->insert([
                'event_id' => 'evt-test-1',
                'type' => 'bimbingan_masuk',
                'payload' => '{}',
                'created_at_ms' => 1764720000000,
            ]);

            CleanLaunchSeeder::resetLiveDatabaseToDefault();

            $this->assertSame(1, DB::table('profiles')->count());
            $this->assertSame(1, DB::table('advisors')->count());
            $this->assertSame(1, DB::table('student_advisors')->count());
            $this->assertSame(0, DB::table('thesis_titles')->count());
            $this->assertSame(0, DB::table('thesis_consultations')->count());
            $this->assertSame(0, DB::table('admin_templates')->count());
            $this->assertSame(0, DB::table('admin_documents')->count());
            $this->assertSame(0, DB::table('student_credentials')->count());
            $this->assertSame(0, DB::table('simta_realtime_events')->count());
        } finally {
            File::delete($tempPath);
        }
    }

    /**
     * Ensure selective backfill cleanup deletes unactivated metadata while keeping already-activated students untouched.
     */
    public function test_cleanup_unactivated_student_profile_backfill_migration_preserves_activated_accounts(): void
    {
        $activatedNim = '09010182428002';
        $unactivatedNim = '09010182428015';
        $originalHash = password_hash('SecretAktif#2026', PASSWORD_BCRYPT);

        DB::table('student_credentials')->insert([
            'nim' => $activatedNim,
            'password_hash' => $originalHash,
            'has_password' => true,
            'is_profile_completed' => true,
            'nama' => 'AULIA AZZAHRA',
        ]);

        DB::table('student_advisors')->insert([
            [
                'student_nim' => $activatedNim,
                'id' => 'sa-'.$activatedNim,
                'student_nama' => 'AULIA AZZAHRA',
                'no_hp' => '088747905153',
            ],
            [
                'student_nim' => $unactivatedNim,
                'id' => 'sa-'.$unactivatedNim,
                'student_nama' => 'AULIA NAZILA SALSABILA',
                'no_hp' => '081200000099',
            ],
        ]);

        DB::table('profiles')->insert([
            [
                'id' => 'mhs-aktif',
                'nim' => $activatedNim,
                'nip' => $activatedNim,
                'nama' => 'AULIA AZZAHRA',
                'role' => 'mahasiswa',
                'is_profile_completed' => true,
                'requires_password_change' => false,
            ],
            [
                'id' => 'mhs-belum',
                'nim' => $unactivatedNim,
                'nip' => $unactivatedNim,
                'nama' => 'AULIA NAZILA SALSABILA',
                'role' => 'mahasiswa',
                'is_profile_completed' => true,
                'requires_password_change' => false,
            ],
        ]);

        DB::table('admin_cms')->insert([
            [
                'id' => 'student-profile-'.$activatedNim,
                'judul' => $activatedNim,
                'kategori' => 'student_profile_meta',
                'isi' => json_encode([
                    'nim' => $activatedNim,
                    'nama' => 'AULIA AZZAHRA',
                    'noHp' => '088747905153',
                    'no_hp' => '088747905153',
                    'isProfileCompleted' => true,
                ]),
                'status' => 'aktif',
                'penulis' => 'Student Profile Auto-Backfill',
                'updated_at' => now(),
            ],
            [
                'id' => 'student-profile-'.$unactivatedNim,
                'judul' => $unactivatedNim,
                'kategori' => 'student_profile_meta',
                'isi' => json_encode([
                    'nim' => $unactivatedNim,
                    'nama' => 'AULIA NAZILA SALSABILA',
                    'noHp' => '081200000099',
                    'isProfileCompleted' => true,
                ]),
                'status' => 'aktif',
                'penulis' => 'Student Profile Auto-Backfill',
                'updated_at' => now(),
            ],
        ]);

        $migration = require base_path('database/migrations/2026_12_04_000001_cleanup_unactivated_student_profile_backfill.php');
        $migration->up();

        $this->assertNull(DB::table('admin_cms')->where('id', 'student-profile-'.$unactivatedNim)->first());
        $unactivatedProfile = DB::table('profiles')->where('id', 'mhs-belum')->first();
        $this->assertSame(0, (int) $unactivatedProfile->is_profile_completed);
        $this->assertSame(1, (int) $unactivatedProfile->requires_password_change);
        $this->assertNull(DB::table('student_advisors')->where('student_nim', $unactivatedNim)->value('no_hp'));

        $activatedCms = DB::table('admin_cms')->where('id', 'student-profile-'.$activatedNim)->first();
        $this->assertNotNull($activatedCms);
        $decodedActivated = json_decode((string) $activatedCms->isi, true);
        $this->assertSame('088747905153', $decodedActivated['noHp']);
        $this->assertTrue($decodedActivated['hasPassword']);
        $this->assertTrue($decodedActivated['isProfileCompleted']);

        $activatedCred = DB::table('student_credentials')->where('nim', $activatedNim)->first();
        $this->assertSame($originalHash, $activatedCred->password_hash);
        $this->assertSame(1, (int) $activatedCred->has_password);
        $this->assertSame(1, (int) $activatedCred->is_profile_completed);
        $this->assertSame('088747905153', DB::table('student_advisors')->where('student_nim', $activatedNim)->value('no_hp'));
    }

    /**
     * Ensure Dr. Abdiansah consultation cleanup deletes only his consultations and events while keeping other lecturers untouched.
     */
    public function test_delete_abdiansah_consultations_migration_preserves_other_lecturers_and_advisors(): void
    {
        $abdiNip = '198410012009121005';
        $otherNip = '198712032022031006';

        DB::table('student_advisors')->insert([
            'student_nim' => '09010282428031',
            'id' => 'sa-09010282428031',
            'student_nama' => 'MUHAMMAD RIZKY ELPARIZA',
            'dospem1_nip' => $abdiNip,
            'dospem2_nip' => '199306042024062006',
        ]);

        DB::table('thesis_consultations')->insert([
            [
                'id' => 'cons-abdi-1',
                'mhs_nim' => '09010282428031',
                'mhs_nama' => 'MUHAMMAD RIZKY ELPARIZA',
                'pembimbing' => 'Pembimbing 1',
                'dosen_nip' => $abdiNip,
                'dosen_nama' => 'Dr. Abdiansah, S.Kom., M.Cs.',
                'status' => 'perlu_revisi',
            ],
            [
                'id' => 'cons-abdi-2',
                'mhs_nim' => '09010182428002',
                'mhs_nama' => 'AULIA AZZAHRA',
                'pembimbing' => 'Pembimbing 1',
                'dosen_nip' => $abdiNip,
                'dosen_nama' => 'Dr. Abdiansah, S.Kom., M.Cs.',
                'status' => 'menunggu_tanggapan',
            ],
            [
                'id' => 'cons-other-1',
                'mhs_nim' => '09010582428059',
                'mhs_nama' => 'NAUFAL RIZKY MEIDEYAN',
                'pembimbing' => 'Pembimbing 1',
                'dosen_nip' => $otherNip,
                'dosen_nama' => 'M. Qurhanul Rizkie, Ph.D',
                'status' => 'perlu_revisi',
            ],
        ]);

        DB::table('simta_realtime_events')->insert([
            [
                'event_id' => 'evt-abdi-1',
                'type' => 'BIMBINGAN_ENTRY_SUBMITTED',
                'payload' => json_encode(['consultation' => ['id' => 'cons-abdi-1', 'dosen_nip' => $abdiNip]]),
                'created_at_ms' => 1796693000000,
            ],
            [
                'event_id' => 'evt-other-1',
                'type' => 'BIMBINGAN_ENTRY_SUBMITTED',
                'payload' => json_encode(['consultation' => ['id' => 'cons-other-1', 'dosen_nip' => $otherNip]]),
                'created_at_ms' => 1796693000100,
            ],
        ]);

        $migration = require base_path('database/migrations/2026_12_09_000001_delete_abdiansah_consultations.php');
        $migration->up();

        $this->assertNull(DB::table('thesis_consultations')->where('id', 'cons-abdi-1')->first());
        $this->assertNull(DB::table('thesis_consultations')->where('id', 'cons-abdi-2')->first());
        $this->assertNotNull(DB::table('thesis_consultations')->where('id', 'cons-other-1')->first());
        $this->assertSame(1, DB::table('thesis_consultations')->count());

        $this->assertNull(DB::table('simta_realtime_events')->where('event_id', 'evt-abdi-1')->first());
        $this->assertNotNull(DB::table('simta_realtime_events')->where('event_id', 'evt-other-1')->first());

        $sa = DB::table('student_advisors')->where('student_nim', '09010282428031')->first();
        $this->assertNotNull($sa);
        $this->assertSame($abdiNip, $sa->dospem1_nip);
    }
}
