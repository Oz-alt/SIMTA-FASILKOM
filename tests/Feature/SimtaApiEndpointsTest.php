<?php

namespace Tests\Feature;

use App\Support\SimtaTableSchema;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class SimtaApiEndpointsTest extends TestCase
{
    use RefreshDatabase;

    /**
     * Ensure query endpoint blocks restricted tables and unfiltered mutations.
     */
    public function test_query_api_blocks_sensitive_tables_and_unfiltered_mutations(): void
    {
        $this->postJson('/api/simta/query', [
            'table' => 'student_credentials',
            'action' => 'select',
        ])->assertStatus(403);

        $this->postJson('/api/simta/query', [
            'table' => 'users',
            'action' => 'select',
        ])->assertStatus(403);

        $this->postJson('/api/simta/query', [
            'table' => 'thesis_titles',
            'action' => 'update',
            'payload' => ['status' => 'disetujui'],
            'filters' => [],
        ])->assertStatus(422);

        $this->postJson('/api/simta/query', [
            'table' => 'thesis_titles',
            'action' => 'delete',
            'filters' => [],
        ])->assertStatus(422);
    }

    /**
     * Ensure query API supports insert, upsert, select with OR filters, update returning, and delete cleanly.
     */
    public function test_query_api_supports_crud_upsert_and_json_roundtrip(): void
    {
        $insertRes = $this->postJson('/api/simta/query', [
            'table' => 'advisors',
            'action' => 'upsert',
            'onConflict' => 'nip',
            'returning' => true,
            'payload' => [[
                'id' => 'adv-test-1',
                'nip' => '198410012009121005',
                'nama' => 'Dr. Abdiansah',
                'keahlian' => ['AI', 'NLP'],
                'kuota_dospem1' => 10,
                'status' => 'Aktif',
            ]],
        ]);

        $insertRes->assertOk();
        $this->assertSame(['AI', 'NLP'], $insertRes->json('data.0.keahlian'));
        $this->assertSame(10, $insertRes->json('data.0.kuota_dospem1'));

        $this->postJson('/api/simta/query', [
            'table' => 'profiles',
            'action' => 'insert',
            'payload' => [
                'id' => 'prof-1',
                'nim' => '09010282428031',
                'nip' => '09010282428031',
                'nama' => 'Mahasiswa Uji',
                'role' => 'mahasiswa',
            ],
        ])->assertOk();

        $orRes = $this->postJson('/api/simta/query', [
            'table' => 'profiles',
            'action' => 'select',
            'columns' => 'id,nim,nama',
            'filters' => [
                ['type' => 'or', 'expression' => 'nim.eq.09010282428031,nip.eq.09010282428031'],
            ],
            'maybeSingle' => true,
        ]);

        $orRes->assertOk();
        $this->assertSame('prof-1', $orRes->json('data.id'));

        $this->postJson('/api/simta/query', [
            'table' => 'thesis_consultations',
            'action' => 'insert',
            'payload' => [
                'id' => 'cons-1',
                'mhs_nim' => '09010282428031',
                'pembimbing' => 'Pembimbing 1',
                'bab_topik' => 'Bab 1 Pendahuluan',
                'status' => 'menunggu_tanggapan',
            ],
        ])->assertOk();

        $updateRes = $this->postJson('/api/simta/query', [
            'table' => 'thesis_consultations',
            'action' => 'update',
            'columns' => 'id',
            'returning' => true,
            'filters' => [
                ['type' => 'eq', 'column' => 'id', 'value' => 'cons-1'],
            ],
            'payload' => [
                'status' => 'disetujui',
                'jenis_revisi' => 'Diterima',
            ],
        ]);

        $updateRes->assertOk();
        $this->assertSame('cons-1', $updateRes->json('data.0.id'));
        $this->assertSame('Pembimbing 1', DB::table('thesis_consultations')->where('id', 'cons-1')->value('pembimbing'));
    }

    /**
     * Ensure RPC endpoints hash/verify student passwords securely without leaking password_hash.
     */
    public function test_rpc_endpoints_manage_student_credentials_and_similarity_securely(): void
    {
        $defaultCheck = $this->postJson('/api/simta/rpc/verify_student_password', [
            'p_nim' => '09010282428031',
            'p_password' => '09010282428031',
        ]);
        $defaultCheck->assertOk();
        $this->assertTrue($defaultCheck->json('data'));

        $this->postJson('/api/simta/rpc/save_student_credential', [
            'p_nim' => '09010282428031',
            'p_password' => 'Rahasia2026!',
            'p_is_profile_completed' => true,
        ])->assertOk();

        $statusRes = $this->postJson('/api/simta/rpc/get_student_credential', [
            'p_nim' => '09010282428031',
        ]);
        $statusRes->assertOk();
        $this->assertTrue($statusRes->json('data.0.has_password'));
        $this->assertTrue($statusRes->json('data.0.is_profile_completed'));
        $this->assertArrayNotHasKey('password_hash', $statusRes->json('data.0'));

        $rejectDefault = $this->postJson('/api/simta/rpc/verify_student_password', [
            'p_nim' => '09010282428031',
            'p_password' => '09010282428031',
        ]);
        $rejectDefault->assertOk();
        $this->assertFalse($rejectDefault->json('data'));

        $acceptCustom = $this->postJson('/api/simta/rpc/verify_student_password', [
            'p_nim' => '09010282428031',
            'p_password' => 'Rahasia2026!',
        ]);
        $acceptCustom->assertOk();
        $this->assertTrue($acceptCustom->json('data'));

        DB::table('thesis_titles')->insert([
            'id' => 'title-sim-1',
            'judul' => 'Implementasi Sistem Monitoring Bimbingan Tugas Akhir',
            'status' => 'disetujui',
        ]);

        $simRes = $this->postJson('/api/simta/rpc/check_title_similarity', [
            'input_title' => 'Sistem Monitoring Bimbingan Tugas Akhir',
        ]);
        $simRes->assertOk();
        $this->assertGreaterThan(50, $simRes->json('data.0.skor_gabungan'));
    }

    /**
     * Ensure storage API uploads and serves repository PDFs while rejecting path traversal.
     */
    public function test_storage_api_uploads_and_serves_files_safely(): void
    {
        Storage::fake('public');

        $file = UploadedFile::fake()->create('laporan.pdf', 128, 'application/pdf');

        $uploadRes = $this->post('/api/simta/storage/upload', [
            'bucket' => 'repository-docs',
            'path' => 'laporan-akhir/laporan-09010282428031.pdf',
            'file' => $file,
        ]);

        $uploadRes->assertOk();
        $publicUrl = $uploadRes->json('data.publicUrl');
        $this->assertSame('/api/simta/storage/repository-docs/laporan-akhir/laporan-09010282428031.pdf', $publicUrl);
        Storage::disk('public')->assertExists('repository-docs/laporan-akhir/laporan-09010282428031.pdf');

        $this->get($publicUrl)->assertOk();

        $this->postJson('/api/simta/storage/upload', [
            'bucket' => 'repository-docs',
            'path' => '../.env',
            'file' => $file,
        ])->assertStatus(422);
    }

    /**
     * Ensure realtime polling endpoint tracks cursors and avoids duplicate replay on mount.
     */
    public function test_realtime_api_broadcasts_and_polls_incrementally(): void
    {
        $this->postJson('/api/simta/realtime/broadcast', [
            'id' => 'evt-1',
            'type' => 'THESIS_TITLE_SUBMITTED',
            'payload' => ['title' => 'Judul Pertama'],
        ])->assertOk();

        $cursorRes = $this->getJson('/api/simta/realtime/events?cursor_only=1');
        $cursorRes->assertOk();
        $cursorId = $cursorRes->json('latest_id');
        $this->assertGreaterThan(0, $cursorId);
        $this->assertSame([], $cursorRes->json('events'));

        $this->postJson('/api/simta/realtime/broadcast', [
            'id' => 'evt-2',
            'type' => 'BIMBINGAN_ENTRY_SUBMITTED',
            'payload' => ['bab_topik' => 'Bab 2'],
        ])->assertOk();

        $pollRes = $this->getJson("/api/simta/realtime/events?after_id={$cursorId}");
        $pollRes->assertOk();
        $this->assertCount(1, $pollRes->json('events'));
        $this->assertSame('evt-2', $pollRes->json('events.0.id'));
    }

    /**
     * Ensure thesis consultation feedback update and upsert fallback persist reviewed_at and dates cleanly.
     */
    public function test_consultation_review_update_and_upsert_fallback_persist_cleanly(): void
    {
        $reviewedAt = '2026-12-01T08:00:00.000Z';

        $this->postJson('/api/simta/query', [
            'table' => 'thesis_consultations',
            'action' => 'insert',
            'payload' => [[
                'id' => 'cons-review-1',
                'mhs_nim' => '09010282428031',
                'mhs_nama' => 'MUHAMMAD RIZKY ELPARIZA',
                'pembimbing' => 'Pembimbing 2',
                'dosen_nama' => 'Yesinta Florensia, S.Kom., M.Kom.',
                'dosen_nip' => '199306042024062006',
                'metode' => 'luring',
                'tanggal' => '2026-10-15',
                'waktu' => '10:00',
                'bab_topik' => 'Diskusi Awal',
                'catatan_mahasiswa' => 'Diskusi Awal',
                'status' => 'menunggu_tanggapan',
            ]],
        ])->assertOk();

        $updateRes = $this->postJson('/api/simta/query', [
            'table' => 'thesis_consultations',
            'action' => 'update',
            'columns' => 'id',
            'returning' => true,
            'filters' => [
                ['type' => 'eq', 'column' => 'id', 'value' => 'cons-review-1'],
            ],
            'payload' => [
                'status' => 'perlu_revisi',
                'jenis_revisi' => 'Minor',
                'masukan_dosen' => '[Revisi Minor] Lengkapi latar belakang.',
                'reviewed_at' => $reviewedAt,
            ],
        ]);

        $updateRes->assertOk();
        $updateRes->assertHeader('Alt-Svc', 'clear');
        $this->assertSame([['id' => 'cons-review-1']], $updateRes->json('data'));

        $row = DB::table('thesis_consultations')->where('id', 'cons-review-1')->first();
        $this->assertNotNull($row);
        $this->assertSame('perlu_revisi', $row->status);
        $this->assertSame('Minor', $row->jenis_revisi);
        $this->assertSame('[Revisi Minor] Lengkapi latar belakang.', $row->masukan_dosen);
        $this->assertSame('2026-10-15', $row->tanggal);
        $this->assertNotNull($row->reviewed_at);

        // Non-existent consultation ID triggers empty update return, followed by upsert fallback.
        $missingUpdateRes = $this->postJson('/api/simta/query', [
            'table' => 'thesis_consultations',
            'action' => 'update',
            'columns' => 'id',
            'returning' => true,
            'filters' => [
                ['type' => 'eq', 'column' => 'id', 'value' => 'cons-fallback-1'],
            ],
            'payload' => [
                'status' => 'perlu_revisi',
                'jenis_revisi' => 'Mayor',
                'masukan_dosen' => '[Revisi Mayor] Perbaiki BAB II.',
                'reviewed_at' => $reviewedAt,
            ],
        ]);

        $missingUpdateRes->assertOk();
        $this->assertSame([], $missingUpdateRes->json('data'));

        $upsertRes = $this->postJson('/api/simta/query', [
            'table' => 'thesis_consultations',
            'action' => 'upsert',
            'onConflict' => 'id',
            'payload' => [[
                'id' => 'cons-fallback-1',
                'mhs_nim' => '09010282428031',
                'mhs_nama' => 'MUHAMMAD RIZKY ELPARIZA',
                'pembimbing' => 'Pembimbing 2',
                'dosen_nama' => 'Yesinta Florensia, S.Kom., M.Kom.',
                'dosen_nip' => '199306042024062006',
                'metode' => 'luring',
                'tanggal' => '2026-10-16',
                'waktu' => '11:00',
                'bab_topik' => 'BAB II',
                'catatan_mahasiswa' => 'Draft BAB II',
                'masukan_dosen' => '[Revisi Mayor] Perbaiki BAB II.',
                'jenis_revisi' => 'Mayor',
                'file_revisi_url' => '',
                'status' => 'perlu_revisi',
                'reviewed_at' => $reviewedAt,
                'created_at' => $reviewedAt,
            ]],
        ]);

        $upsertRes->assertOk();
        $fallbackRow = DB::table('thesis_consultations')->where('id', 'cons-fallback-1')->first();
        $this->assertNotNull($fallbackRow);
        $this->assertSame('perlu_revisi', $fallbackRow->status);
        $this->assertSame('Mayor', $fallbackRow->jenis_revisi);
        $this->assertSame('2026-10-16', $fallbackRow->tanggal);
        $this->assertNotNull($fallbackRow->reviewed_at);
    }

    /**
     * Ensure bootstrap endpoint returns startup datasets in one request and direct review endpoint saves feedback cleanly.
     */
    public function test_bootstrap_and_direct_consultation_review_endpoints_work(): void
    {
        DB::table('advisors')->insert([
            [
                'nip' => '198410012009121005',
                'id' => 'adv-1',
                'nama' => 'Dr. Abdiansah, S.Kom., M.Cs.',
                'status' => 'Aktif',
            ],
            [
                'nip' => '199306042024062006',
                'id' => 'adv-2',
                'nama' => 'Yesinta Florensia, S.Kom., M.Kom.',
                'status' => 'Aktif',
            ],
        ]);

        DB::table('thesis_consultations')->insert([
            'id' => 'cons-direct-1',
            'mhs_nim' => '09010282428031',
            'mhs_nama' => 'MUHAMMAD RIZKY ELPARIZA',
            'pembimbing' => 'Pembimbing 1',
            'dosen_nama' => 'Dr. Abdiansah, S.Kom., M.Cs.',
            'dosen_nip' => '198410012009121005',
            'metode' => 'luring',
            'tanggal' => '2026-10-13',
            'waktu' => '15:00',
            'bab_topik' => 'Diskusi lanjutan project tugas akhir',
            'catatan_mahasiswa' => 'Diskusi lanjutan project tugas akhir',
            'status' => 'menunggu_tanggapan',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $bootRes = $this->getJson('/api/simta/bootstrap?tables=advisors,thesis_consultations');
        $bootRes->assertOk();
        $bootRes->assertHeader('Alt-Svc', 'clear');
        $this->assertCount(2, $bootRes->json('data.advisors'));
        $this->assertSame('Dr. Abdiansah, S.Kom., M.Cs.', $bootRes->json('data.advisors.0.nama'));
        $this->assertCount(1, $bootRes->json('data.thesis_consultations'));

        $reviewRes = $this->postJson('/api/simta/consultations/cons-direct-1/review', [
            'status' => 'perlu_revisi',
            'jenis_revisi' => 'Minor',
            'masukan_dosen' => '[Revisi Minor] Lanjutkan',
            'reviewed_at' => '2026-12-02T02:16:00.000Z',
        ]);
        $reviewRes->assertOk();
        $reviewRes->assertHeader('Alt-Svc', 'clear');
        $this->assertSame([['id' => 'cons-direct-1']], $reviewRes->json('data'));

        $updated = DB::table('thesis_consultations')->where('id', 'cons-direct-1')->first();
        $this->assertNotNull($updated);
        $this->assertSame('perlu_revisi', $updated->status);
        $this->assertSame('Minor', $updated->jenis_revisi);
        $this->assertSame('[Revisi Minor] Lanjutkan', $updated->masukan_dosen);

        // Non-existent ID with fallback_row should upsert cleanly in the same request.
        $fallbackRes = $this->postJson('/api/simta/consultations/cons-direct-2/review', [
            'status' => 'disetujui',
            'jenis_revisi' => 'Diterima',
            'masukan_dosen' => '[Diterima] Bagus',
            'reviewed_at' => '2026-12-02T02:17:00.000Z',
            'fallback_row' => [
                'mhs_nim' => '09010282428031',
                'mhs_nama' => 'MUHAMMAD RIZKY ELPARIZA',
                'pembimbing' => 'Pembimbing 1',
                'metode' => 'luring',
                'tanggal' => '2026-10-14',
                'waktu' => '10:00',
                'bab_topik' => 'Bab IV',
                'masukan_dosen' => '[Diterima] Bagus',
                'jenis_revisi' => 'Diterima',
                'status' => 'disetujui',
                'reviewed_at' => '2026-12-02T02:17:00.000Z',
                'created_at' => '2026-12-02T02:17:00.000Z',
            ],
        ]);
        $fallbackRes->assertOk();
        $this->assertSame([['id' => 'cons-direct-2']], $fallbackRes->json('data'));
        $this->assertSame('disetujui', DB::table('thesis_consultations')->where('id', 'cons-direct-2')->value('status'));
    }

    /**
     * Ensure bootstrap scopes mahasiswa payloads and table file-cache invalidates cleanly on mutations.
     */
    public function test_bootstrap_scopes_mahasiswa_and_invalidates_table_cache_on_write(): void
    {
        DB::table('student_advisors')->insert([
            [
                'student_nim' => '09010282428031',
                'id' => 'sa-1',
                'student_nama' => 'Student One',
                'dospem1_nip' => '198410012009121005',
            ],
            [
                'student_nim' => '09010282428099',
                'id' => 'sa-2',
                'student_nama' => 'Student Other',
                'dospem1_nip' => '198410012009121005',
            ],
        ]);

        DB::table('thesis_consultations')->insert([
            [
                'id' => 'cons-scope-1',
                'mhs_nim' => '09010282428031',
                'mhs_nama' => 'Student One',
                'status' => 'menunggu_tanggapan',
            ],
            [
                'id' => 'cons-scope-2',
                'mhs_nim' => '09010282428099',
                'mhs_nama' => 'Student Other',
                'status' => 'menunggu_tanggapan',
            ],
        ]);

        DB::table('profiles')->insert([
            [
                'id' => 'prof-mhs-1',
                'nim' => '09010282428031',
                'nama' => 'Student One',
                'avatar_url' => 'data:image/png;base64,AAA',
                'role' => 'mahasiswa',
            ],
            [
                'id' => 'prof-mhs-2',
                'nim' => '09010282428099',
                'nama' => 'Student Other',
                'avatar_url' => 'data:image/png;base64,BBB',
                'role' => 'mahasiswa',
            ],
        ]);

        DB::table('admin_cms')->insert([
            [
                'id' => 'student-profile-09010282428031',
                'kategori' => 'student_profile_meta',
                'isi' => '{}',
            ],
            [
                'id' => 'student-profile-09010282428099',
                'kategori' => 'student_profile_meta',
                'isi' => '{"avatar_url":"data:image/png;base64,BIG"}',
            ],
            [
                'id' => 'settings_min_bimbingan',
                'kategori' => 'system_settings_min_bimbingan',
                'isi' => '{"minPerAdvisor":12}',
            ],
        ]);

        SimtaTableSchema::$enableTableCacheInTests = true;
        try {
            SimtaTableSchema::invalidateTableCache('student_advisors');
            SimtaTableSchema::invalidateTableCache('thesis_consultations');
            SimtaTableSchema::invalidateTableCache('profiles');
            SimtaTableSchema::invalidateTableCache('admin_cms');

            $scoped = $this->getJson('/api/simta/bootstrap?tables=student_advisors,thesis_consultations,profiles,admin_cms&role=mahasiswa&nim=09010282428031');
            $scoped->assertOk();
            $this->assertCount(1, $scoped->json('data.student_advisors'));
            $this->assertSame('09010282428031', $scoped->json('data.student_advisors.0.student_nim'));
            $this->assertCount(1, $scoped->json('data.thesis_consultations'));
            $this->assertSame('cons-scope-1', $scoped->json('data.thesis_consultations.0.id'));

            $profiles = collect($scoped->json('data.profiles'))->keyBy('id');
            $this->assertSame('data:image/png;base64,AAA', $profiles['prof-mhs-1']['avatar_url']);
            $this->assertNull($profiles['prof-mhs-2']['avatar_url']);

            $cmsIds = collect($scoped->json('data.admin_cms'))->pluck('id')->all();
            $this->assertContains('student-profile-09010282428031', $cmsIds);
            $this->assertContains('settings_min_bimbingan', $cmsIds);
            $this->assertNotContains('student-profile-09010282428099', $cmsIds);

            $initialVer = (int) ($scoped->json('versions.thesis_consultations') ?? 0);

            // Out-of-band DB change stays cached briefly until invalidated by an API write.
            DB::table('thesis_consultations')->where('id', 'cons-scope-1')->update(['bab_topik' => 'Raw DB']);
            $cachedRead = $this->getJson('/api/simta/bootstrap?tables=thesis_consultations&role=mahasiswa&nim=09010282428031');
            $this->assertNull($cachedRead->json('data.thesis_consultations.0.bab_topik'));

            // API write bumps cache version and exposes updated rows immediately.
            $this->postJson('/api/simta/consultations/cons-scope-1/review', [
                'status' => 'disetujui',
                'jenis_revisi' => 'Diterima',
                'masukan_dosen' => '[Diterima] Ok',
            ])->assertOk();

            $freshRead = $this->getJson('/api/simta/bootstrap?tables=thesis_consultations&role=mahasiswa&nim=09010282428031');
            $this->assertSame('disetujui', $freshRead->json('data.thesis_consultations.0.status'));
            $this->assertSame('Raw DB', $freshRead->json('data.thesis_consultations.0.bab_topik'));
            $this->assertGreaterThan($initialVer, (int) $freshRead->json('versions.thesis_consultations'));

            $rtRes = $this->getJson('/api/simta/realtime/events?cursor_only=1');
            $rtRes->assertOk();
            $this->assertGreaterThan($initialVer, (int) $rtRes->json('versions.thesis_consultations'));
        } finally {
            SimtaTableSchema::$enableTableCacheInTests = false;
        }
    }
}
