<?php

namespace App\Http\Controllers;

use App\Mail\ConsultationNotificationMail;
use App\Support\MailConfigValidator;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

class ConsultationEmailNotificationController extends Controller
{
    /**
     * Send consultation submission (to advisor) or validation response (to student) notification email.
     */
    public function sendEmail(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'consultation_id' => ['required', 'string', 'max:191'],
            'event_type' => ['required', 'in:entry,response'],
        ]);

        $consultationId = trim($validated['consultation_id']);
        $eventType = $validated['event_type'];

        if (! Schema::hasTable('thesis_consultations')) {
            return response()->json([
                'success' => false,
                'status' => 'unavailable',
                'message' => 'Tabel konsultasi belum tersedia.',
            ], 200);
        }

        $row = DB::table('thesis_consultations')->where('id', $consultationId)->first();

        if ($row === null) {
            return response()->json([
                'success' => false,
                'status' => 'not_found',
                'message' => 'Data bimbingan tidak ditemukan di database.',
            ], 200);
        }

        $mhsNim = trim((string) ($row->mhs_nim ?? ''));
        $mhsNama = trim((string) ($row->mhs_nama ?? 'Mahasiswa'));
        $dosenNip = trim((string) ($row->dosen_nip ?? ''));
        $dosenNama = trim((string) ($row->dosen_nama ?? 'Dosen Pembimbing'));
        $pembimbingRaw = (string) ($row->pembimbing ?? '1');
        $pembimbingLabel = str_contains($pembimbingRaw, '2') ? 'Pembimbing 2' : 'Pembimbing 1';

        $statusRaw = strtolower(trim((string) ($row->status ?? 'menunggu_tanggapan')));
        $jenisRevisi = trim((string) ($row->jenis_revisi ?? ''));

        if ($eventType === 'response' && $statusRaw === 'menunggu_tanggapan') {
            return response()->json([
                'success' => false,
                'status' => 'not_responded',
                'message' => 'Sesi bimbingan ini belum mendapatkan tanggapan dosen.',
            ], 200);
        }

        $recipientEmail = $eventType === 'entry'
            ? $this->resolveLecturerEmail($dosenNip, $dosenNama)
            : $this->resolveStudentEmail($mhsNim);

        if ($recipientEmail === '') {
            return response()->json([
                'success' => false,
                'status' => 'skipped_no_email',
                'message' => $eventType === 'entry'
                    ? 'Email aktif dosen pembimbing belum tersedia.'
                    : 'Email aktif pribadi mahasiswa belum diisi.',
            ], 200);
        }

        $masukanClean = trim((string) preg_replace(
            '/^\[(Revisi Mayor|Revisi Minor|Mayor|Minor|Menunggu|Diterima|Disetujui|Ditolak)\]\s*/i',
            '',
            trim((string) ($row->masukan_dosen ?? ''))
        ));

        $dedupFingerprint = sha1(implode('|', [
            $eventType,
            $consultationId,
            $statusRaw,
            $jenisRevisi,
            $masukanClean,
            $recipientEmail,
        ]));

        if (! Cache::add("simta_cons_mail_{$dedupFingerprint}", true, 60)) {
            return response()->json([
                'success' => true,
                'status' => 'deduplicated',
                'event_type' => $eventType,
                'email' => $recipientEmail,
            ], 200);
        }

        $statusLabel = $this->resolveStatusLabel($statusRaw, $jenisRevisi);
        $baseUrl = $this->resolveBaseUrl($request);
        $actionUrl = $eventType === 'entry'
            ? "{$baseUrl}/dosen/validasi?nim=".urlencode($mhsNim)
            : "{$baseUrl}/thesis/consultations";

        $metodeRaw = strtolower(trim((string) ($row->metode ?? 'luring')));
        $metodeLabel = $metodeRaw === 'daring' || $metodeRaw === 'online'
            ? 'Online / Daring'
            : 'Offline / Tatap Muka';

        $tanggalLabel = $this->formatTanggal((string) ($row->tanggal ?? ''));
        $waktuLabel = trim((string) ($row->waktu ?? ''));

        try {
            MailConfigValidator::ensureReady();

            Mail::to($recipientEmail)->send(new ConsultationNotificationMail(
                eventType: $eventType,
                recipientName: $eventType === 'entry' ? $dosenNama : $mhsNama,
                mhsNama: $mhsNama,
                mhsNim: $mhsNim,
                dosenNama: $dosenNama,
                pembimbingLabel: $pembimbingLabel,
                babTopik: trim((string) ($row->bab_topik ?? 'Bimbingan Tugas Akhir')),
                tanggal: $tanggalLabel,
                waktu: $waktuLabel,
                metodeLabel: $metodeLabel,
                statusLabel: $statusLabel,
                catatanMahasiswa: trim((string) ($row->catatan_mahasiswa ?? '')),
                masukanDosen: $masukanClean,
                actionUrl: $actionUrl,
            ));

            Log::info("Email bimbingan ({$eventType}) berhasil dikirim ke {$recipientEmail} untuk ID {$consultationId}.");

            return response()->json([
                'success' => true,
                'status' => 'sent',
                'event_type' => $eventType,
                'email' => $recipientEmail,
            ]);
        } catch (\Throwable $e) {
            Log::warning("Gagal mengirim email bimbingan ({$eventType}) ke {$recipientEmail}: ".$e->getMessage());

            return response()->json([
                'success' => false,
                'status' => 'failed',
                'event_type' => $eventType,
                'email' => $recipientEmail,
                'message' => 'Gagal mengirim email notifikasi bimbingan: '.$e->getMessage(),
            ], 200);
        }
    }

    /**
     * Resolve active lecturer email from `advisors` or `profiles`.
     */
    private function resolveLecturerEmail(string $nip, string $nama): string
    {
        if (Schema::hasTable('advisors')) {
            if ($nip !== '') {
                $email = (string) (DB::table('advisors')->where('nip', $nip)->value('email') ?? '');
                if ($this->isValidOutboundEmail($email)) {
                    return trim($email);
                }
            }

            if ($nama !== '') {
                $baseName = strtolower(trim(explode(',', $nama)[0]));
                $advisors = DB::table('advisors')->get(['nama', 'email']);
                foreach ($advisors as $adv) {
                    $advBase = strtolower(trim(explode(',', (string) ($adv->nama ?? ''))[0]));
                    if ($baseName !== '' && $advBase === $baseName && $this->isValidOutboundEmail((string) ($adv->email ?? ''))) {
                        return trim((string) $adv->email);
                    }
                }
            }
        }

        if ($nip !== '' && Schema::hasTable('profiles')) {
            $profileEmail = (string) (DB::table('profiles')
                ->where('nip', $nip)
                ->whereIn('role', ['dosen', 'kaprodi'])
                ->value('email') ?? '');

            if ($this->isValidOutboundEmail($profileEmail)) {
                return trim($profileEmail);
            }
        }

        return '';
    }

    /**
     * Resolve active personal student email (excluding non-routable @student.unsri.ac.id placeholder).
     */
    private function resolveStudentEmail(string $nim): string
    {
        if ($nim === '') {
            return '';
        }

        if (Schema::hasTable('admin_cms')) {
            $cmsRow = DB::table('admin_cms')->where('id', "student-profile-{$nim}")->first();
            if ($cmsRow !== null && ! empty($cmsRow->isi)) {
                $parsed = is_string($cmsRow->isi) ? json_decode($cmsRow->isi, true) : (array) $cmsRow->isi;
                $cmsEmail = is_array($parsed) ? (string) ($parsed['email'] ?? '') : '';
                if ($this->isValidOutboundEmail($cmsEmail)) {
                    return trim($cmsEmail);
                }
            }
        }

        if (Schema::hasTable('profiles')) {
            $profEmail = (string) (DB::table('profiles')
                ->where(function ($query) use ($nim): void {
                    $query->where('nim', $nim)->orWhere('nip', $nim);
                })
                ->value('email') ?? '');

            if ($this->isValidOutboundEmail($profEmail)) {
                return trim($profEmail);
            }
        }

        return '';
    }

    /**
     * Check whether an address is a deliverable non-placeholder email.
     */
    private function isValidOutboundEmail(string $email): bool
    {
        $clean = trim($email);
        if ($clean === '' || filter_var($clean, FILTER_VALIDATE_EMAIL) === false) {
            return false;
        }

        return preg_match('/@student\.unsri\.ac\.id$/i', $clean) !== 1;
    }

    /**
     * Format consultation status/revision into a human-readable Indonesian label.
     */
    private function resolveStatusLabel(string $statusRaw, string $jenisRevisi): string
    {
        if ($statusRaw === 'disetujui') {
            return 'Disetujui';
        }

        if ($statusRaw === 'ditolak') {
            return 'Ditolak';
        }

        if ($statusRaw === 'perlu_revisi') {
            $lowerJenis = strtolower(trim($jenisRevisi));
            if ($lowerJenis === 'mayor' || $lowerJenis === 'revisi mayor') {
                return 'Revisi Mayor';
            }
            if ($lowerJenis === 'ditolak') {
                return 'Ditolak';
            }

            return 'Revisi Minor';
        }

        return 'Menunggu Tanggapan';
    }

    /**
     * Format YYYY-MM-DD date string cleanly into Indonesian date display.
     */
    private function formatTanggal(string $rawDate): string
    {
        $clean = trim($rawDate);
        if ($clean === '') {
            return '-';
        }

        try {
            return Carbon::parse($clean)->locale('id')->translatedFormat('d F Y');
        } catch (\Throwable) {
            return $clean;
        }
    }

    /**
     * Resolve production/public base URL safely without falling back to localhost on live requests.
     */
    private function resolveBaseUrl(Request $request): string
    {
        $schemeAndHost = $request->getSchemeAndHttpHost();
        if (! Str::contains($schemeAndHost, ['localhost', '127.0.0.1'])) {
            return rtrim($schemeAndHost, '/');
        }

        $configuredAppUrl = rtrim((string) config('app.url'), '/');
        if ($configuredAppUrl !== '' && ! Str::contains($configuredAppUrl, ['localhost', '127.0.0.1'])) {
            return $configuredAppUrl;
        }

        return rtrim($schemeAndHost, '/');
    }
}

