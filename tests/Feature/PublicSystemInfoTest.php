<?php

namespace Tests\Feature;

use App\Support\SimtaTableSchema;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class PublicSystemInfoTest extends TestCase
{
    use RefreshDatabase;

    /**
     * Ensure public routes receive default automated metadata even before database customization.
     */
    public function test_public_routes_share_default_public_info_metadata(): void
    {
        $this->get('/')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('BerandaPage')
                ->where('publicInfo.minPerAdvisor', 12)
                ->where('publicInfo.minTotalSessions', 24)
                ->where('publicInfo.repositoryCount', 0)
                ->where('publicInfo.activeDocuments', [])
            );

        $this->get('/documents')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('DokumenPage')
                ->where('publicInfo.minPerAdvisor', 12)
                ->where('publicInfo.minTotalSessions', 24)
                ->where('publicInfo.activeDocuments', [])
            );

        $this->get('/login')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('LoginPage')
                ->where('publicInfo.minPerAdvisor', 12)
            );
    }

    /**
     * Ensure updating CMS settings, active documents, and repositories automatically reflects on public routes.
     */
    public function test_public_info_automatically_syncs_cms_documents_and_repositories_updates(): void
    {
        SimtaTableSchema::$enableTableCacheInTests = true;
        SimtaTableSchema::invalidateTableCache('admin_cms');
        SimtaTableSchema::invalidateTableCache('admin_documents');
        SimtaTableSchema::invalidateTableCache('thesis_repositories');

        try {
            // Prime cache with initial public fetch
            $this->get('/')
                ->assertOk()
                ->assertInertia(fn (Assert $page) => $page->where('publicInfo.minPerAdvisor', 12));

            // Update minimum guidance requirement via query API (which invalidates table cache)
            $this->postJson('/api/simta/query', [
                'table' => 'admin_cms',
                'action' => 'upsert',
                'onConflict' => 'id',
                'payload' => [[
                    'id' => 'settings_min_bimbingan',
                    'judul' => 'Pengaturan Minimal Bimbingan',
                    'kategori' => 'system_settings_min_bimbingan',
                    'isi' => json_encode(['minPerAdvisor' => 8, 'minTotal' => 16]),
                    'status' => 'publikasi',
                    'penulis' => 'Kaprodi',
                ]],
            ])->assertOk();

            // Insert active real-URL document, active placeholder document (#), and inactive document
            $this->postJson('/api/simta/query', [
                'table' => 'admin_documents',
                'action' => 'upsert',
                'onConflict' => 'id',
                'payload' => [
                    [
                        'id' => 'doc-live-1',
                        'nama' => 'Panduan Terbaru TA 2026',
                        'jenis' => 'Panduan TA',
                        'deskripsi' => 'Dokumen resmi aktif.',
                        'file_name' => 'panduan-2026.pdf',
                        'file_url' => 'https://drive.google.com/file/d/test123/view',
                        'tanggal_upload' => '2026-12-02',
                        'status' => 'aktif',
                        'uploader' => 'Admin SIMONITA',
                    ],
                    [
                        'id' => 'doc-placeholder',
                        'nama' => 'Placeholder Draft',
                        'jenis' => 'Panduan TA',
                        'deskripsi' => 'Tidak memiliki URL nyata.',
                        'file_name' => 'draft.pdf',
                        'file_url' => '#',
                        'tanggal_upload' => '2026-12-01',
                        'status' => 'aktif',
                        'uploader' => 'Admin SIMONITA',
                    ],
                    [
                        'id' => 'doc-inactive',
                        'nama' => 'Dokumen Nonaktif',
                        'jenis' => 'Panduan TA',
                        'deskripsi' => 'Sudah dinonaktifkan.',
                        'file_name' => 'old.pdf',
                        'file_url' => 'https://example.com/old.pdf',
                        'tanggal_upload' => '2026-11-20',
                        'status' => 'nonaktif',
                        'uploader' => 'Admin SIMONITA',
                    ],
                ],
            ])->assertOk();

            // Insert repository rows via query API
            DB::table('thesis_repositories')->insert([
                [
                    'id' => 'repo-1',
                    'mhs_nim' => '09010182428001',
                    'mhs_nama' => 'Mahasiswa Uji 1',
                    'judul' => 'Implementasi Trigram SIMONITA',
                    'status' => 'Published',
                ],
                [
                    'id' => 'repo-2',
                    'mhs_nim' => '09010182428002',
                    'mhs_nama' => 'Mahasiswa Uji 2',
                    'judul' => 'Sistem Penjadwalan Sidang Otomatis',
                    'status' => 'Published',
                ],
            ]);
            SimtaTableSchema::invalidateTableCache('thesis_repositories');

            $this->get('/')
                ->assertOk()
                ->assertInertia(fn (Assert $page) => $page
                    ->where('publicInfo.minPerAdvisor', 8)
                    ->where('publicInfo.minTotalSessions', 16)
                    ->where('publicInfo.repositoryCount', 2)
                );

            $this->get('/documents')
                ->assertOk()
                ->assertInertia(fn (Assert $page) => $page
                    ->where('publicInfo.minPerAdvisor', 8)
                    ->has('publicInfo.activeDocuments', 1)
                    ->where('publicInfo.activeDocuments.0.id', 'doc-live-1')
                    ->where('publicInfo.activeDocuments.0.status', 'aktif')
                );
        } finally {
            SimtaTableSchema::invalidateTableCache('admin_cms');
            SimtaTableSchema::invalidateTableCache('admin_documents');
            SimtaTableSchema::invalidateTableCache('thesis_repositories');
            SimtaTableSchema::$enableTableCacheInTests = false;
        }
    }
}
