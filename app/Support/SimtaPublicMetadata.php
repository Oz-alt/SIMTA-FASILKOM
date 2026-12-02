<?php

namespace App\Support;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

class SimtaPublicMetadata
{
    /**
     * Default minimum bimbingan per pembimbing when CMS config is absent.
     */
    public const DEFAULT_MIN_PER_ADVISOR = 12;

    /**
     * Default minimum total bimbingan sessions for defense eligibility.
     */
    public const DEFAULT_MIN_TOTAL_SESSIONS = 24;

    /**
     * Resolve cached, safe public metadata from SIMONITA database tables for guest & public pages.
     *
     * @return array{
     *     minPerAdvisor: int,
     *     minTotalSessions: int,
     *     repositoryCount: int,
     *     activeDocuments: array<int, array<string, string>>
     * }
     */
    public static function resolve(): array
    {
        $minPerAdvisor = self::DEFAULT_MIN_PER_ADVISOR;
        $minTotalSessions = self::DEFAULT_MIN_TOTAL_SESSIONS;
        $repositoryCount = 0;
        $activeDocuments = [];

        try {
            if (Schema::hasTable('admin_cms')) {
                $cmsRows = SimtaTableSchema::rememberTableRows(
                    'admin_cms',
                    'bootstrap',
                    static function (): array {
                        return DB::table('admin_cms')
                            ->select('*')
                            ->orderBy('updated_at', 'desc')
                            ->get()
                            ->map(static fn (object $row): array => SimtaTableSchema::formatRowForResponse($row))
                            ->values()
                            ->all();
                    }
                );

                foreach ($cmsRows as $row) {
                    $id = (string) ($row['id'] ?? '');
                    $kategori = (string) ($row['kategori'] ?? '');
                    if ($id !== 'settings_min_bimbingan' && $kategori !== 'system_settings_min_bimbingan') {
                        continue;
                    }

                    $rawContent = $row['isi'] ?? null;
                    $parsed = is_string($rawContent) ? json_decode($rawContent, true) : $rawContent;
                    if (is_array($parsed) && (int) ($parsed['minPerAdvisor'] ?? 0) > 0) {
                        $minPerAdvisor = (int) $parsed['minPerAdvisor'];
                        $minTotalSessions = (int) ($parsed['minTotal'] ?? 0) > 0
                            ? (int) $parsed['minTotal']
                            : $minPerAdvisor * 2;
                    }
                    break;
                }
            }
        } catch (\Throwable) {
            // Gunakan bawaan sistem apabila tabel admin_cms belum tersedia
        }

        try {
            if (Schema::hasTable('thesis_repositories')) {
                $repoRows = SimtaTableSchema::rememberTableRows(
                    'thesis_repositories',
                    'bootstrap',
                    static function (): array {
                        return DB::table('thesis_repositories')
                            ->select('*')
                            ->get()
                            ->map(static fn (object $row): array => SimtaTableSchema::formatRowForResponse($row))
                            ->values()
                            ->all();
                    }
                );

                $repositoryCount = count($repoRows);
            }
        } catch (\Throwable) {
            $repositoryCount = 0;
        }

        try {
            if (Schema::hasTable('admin_documents')) {
                $docRows = SimtaTableSchema::rememberTableRows(
                    'admin_documents',
                    'bootstrap',
                    static function (): array {
                        return DB::table('admin_documents')
                            ->select('*')
                            ->orderBy('tanggal_upload', 'desc')
                            ->get()
                            ->map(static fn (object $row): array => SimtaTableSchema::formatRowForResponse($row))
                            ->values()
                            ->all();
                    }
                );

                foreach ($docRows as $doc) {
                    $status = strtolower(trim((string) ($doc['status'] ?? '')));
                    $fileUrl = trim((string) ($doc['file_url'] ?? ''));
                    if ($status !== 'aktif' || $fileUrl === '' || $fileUrl === '#') {
                        continue;
                    }

                    $activeDocuments[] = [
                        'id' => (string) ($doc['id'] ?? ''),
                        'nama' => (string) ($doc['nama'] ?? ''),
                        'jenis' => (string) ($doc['jenis'] ?? 'Panduan TA'),
                        'deskripsi' => (string) ($doc['deskripsi'] ?? ''),
                        'file_name' => (string) ($doc['file_name'] ?? 'dokumen.pdf'),
                        'file_url' => $fileUrl,
                        'tanggal_upload' => (string) ($doc['tanggal_upload'] ?? ''),
                        'status' => 'aktif',
                    ];
                }
            }
        } catch (\Throwable) {
            $activeDocuments = [];
        }

        return [
            'minPerAdvisor' => $minPerAdvisor,
            'minTotalSessions' => $minTotalSessions,
            'repositoryCount' => $repositoryCount,
            'activeDocuments' => $activeDocuments,
        ];
    }
}
