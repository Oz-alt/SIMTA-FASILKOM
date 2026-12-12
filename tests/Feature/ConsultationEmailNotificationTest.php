<?php

namespace Tests\Feature;

use App\Mail\ConsultationNotificationMail;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class ConsultationEmailNotificationTest extends TestCase
{
    use RefreshDatabase;

    /**
     * Ensure new consultation submission emails the assigned advisor from advisors table and deduplicates retries.
     */
    public function test_entry_consultation_sends_email_to_advisor_and_deduplicates_duplicate_calls(): void
    {
        Mail::fake();

        DB::table('advisors')->insert([
            'nip' => '198410012009121005',
            'id' => 'adv-abdiansah',
            'nama' => 'Dr. Abdiansah, S.Kom., M.Cs.',
            'email' => 'abdiansah@unsri.ac.id',
            'status' => 'aktif',
        ]);

        DB::table('thesis_consultations')->insert([
            'id' => 'cons-entry-1',
            'mhs_nim' => '09010282428031',
            'mhs_nama' => 'MUHAMMAD RIZKY ELPARIZA',
            'pembimbing' => 'Pembimbing 1',
            'dosen_nip' => '198410012009121005',
            'dosen_nama' => 'Dr. Abdiansah, S.Kom., M.Cs.',
            'metode' => 'luring',
            'tanggal' => '2026-12-12',
            'waktu' => '10:00',
            'bab_topik' => 'Bab 1 Pendahuluan',
            'catatan_mahasiswa' => 'Mohon review rumusan masalah.',
            'status' => 'menunggu_tanggapan',
            'created_at' => now(),
        ]);

        $first = $this->postJson('/api/consultations/send-email', [
            'consultation_id' => 'cons-entry-1',
            'event_type' => 'entry',
        ]);

        $first->assertOk()->assertJson([
            'success' => true,
            'status' => 'sent',
            'event_type' => 'entry',
            'email' => 'abdiansah@unsri.ac.id',
        ]);

        Mail::assertSent(ConsultationNotificationMail::class, 1);
        Mail::assertSent(ConsultationNotificationMail::class, function (ConsultationNotificationMail $mail): bool {
            return $mail->hasTo('abdiansah@unsri.ac.id')
                && $mail->eventType === 'entry'
                && $mail->mhsNim === '09010282428031'
                && $mail->babTopik === 'Bab 1 Pendahuluan'
                && $mail->catatanMahasiswa === 'Mohon review rumusan masalah.';
        });

        $duplicate = $this->postJson('/api/consultations/send-email', [
            'consultation_id' => 'cons-entry-1',
            'event_type' => 'entry',
        ]);

        $duplicate->assertOk()->assertJson([
            'success' => true,
            'status' => 'deduplicated',
            'email' => 'abdiansah@unsri.ac.id',
        ]);

        Mail::assertSent(ConsultationNotificationMail::class, 1);
    }

    /**
     * Ensure lecturer validation response emails student active personal address cleanly.
     */
    public function test_response_consultation_sends_email_to_student_personal_email(): void
    {
        Mail::fake();

        DB::table('admin_cms')->insert([
            'id' => 'student-profile-09010282428031',
            'judul' => '09010282428031',
            'kategori' => 'student_profile_meta',
            'isi' => json_encode([
                'nim' => '09010282428031',
                'email' => 'rizky.elpariza@gmail.com',
                'isProfileCompleted' => true,
            ]),
            'status' => 'aktif',
            'updated_at' => now(),
        ]);

        DB::table('thesis_consultations')->insert([
            'id' => 'cons-resp-1',
            'mhs_nim' => '09010282428031',
            'mhs_nama' => 'MUHAMMAD RIZKY ELPARIZA',
            'pembimbing' => 'Pembimbing 1',
            'dosen_nip' => '198410012009121005',
            'dosen_nama' => 'Dr. Abdiansah, S.Kom., M.Cs.',
            'metode' => 'daring',
            'tanggal' => '2026-12-12',
            'waktu' => '14:00',
            'bab_topik' => 'Bab 2 Tinjauan Pustaka',
            'masukan_dosen' => '[Revisi Minor] Perbaiki kutipan jurnal terbaru.',
            'status' => 'perlu_revisi',
            'jenis_revisi' => 'Minor',
            'reviewed_at' => now(),
        ]);

        $response = $this->postJson('/api/consultations/send-email', [
            'consultation_id' => 'cons-resp-1',
            'event_type' => 'response',
        ]);

        $response->assertOk()->assertJson([
            'success' => true,
            'status' => 'sent',
            'event_type' => 'response',
            'email' => 'rizky.elpariza@gmail.com',
        ]);

        Mail::assertSent(ConsultationNotificationMail::class, function (ConsultationNotificationMail $mail): bool {
            return $mail->hasTo('rizky.elpariza@gmail.com')
                && $mail->eventType === 'response'
                && $mail->statusLabel === 'Revisi Minor'
                && $mail->masukanDosen === 'Perbaiki kutipan jurnal terbaru.'
                && $mail->metodeLabel === 'Online / Daring';
        });
    }

    /**
     * Ensure students without personal email (or @student.unsri.ac.id only), pending consultations, and missing IDs skip gracefully.
     */
    public function test_consultation_email_skips_cleanly_when_no_personal_email_or_unresponded(): void
    {
        Mail::fake();

        DB::table('profiles')->insert([
            'id' => 'prof-dummy-email',
            'nim' => '09010182428002',
            'nip' => '09010182428002',
            'nama' => 'AULIA AZZAHRA',
            'email' => '09010182428002@student.unsri.ac.id',
            'role' => 'mahasiswa',
        ]);

        DB::table('thesis_consultations')->insert([
            [
                'id' => 'cons-no-email',
                'mhs_nim' => '09010182428002',
                'mhs_nama' => 'AULIA AZZAHRA',
                'pembimbing' => 'Pembimbing 1',
                'dosen_nip' => '198410012009121005',
                'dosen_nama' => 'Dr. Abdiansah, S.Kom., M.Cs.',
                'status' => 'disetujui',
                'jenis_revisi' => 'Disetujui',
            ],
            [
                'id' => 'cons-pending-only',
                'mhs_nim' => '09010282428031',
                'mhs_nama' => 'MUHAMMAD RIZKY ELPARIZA',
                'pembimbing' => 'Pembimbing 1',
                'dosen_nip' => '198410012009121005',
                'dosen_nama' => 'Dr. Abdiansah, S.Kom., M.Cs.',
                'status' => 'menunggu_tanggapan',
                'jenis_revisi' => null,
            ],
        ]);

        $this->postJson('/api/consultations/send-email', [
            'consultation_id' => 'cons-no-email',
            'event_type' => 'response',
        ])->assertOk()->assertJson([
            'success' => false,
            'status' => 'skipped_no_email',
        ]);

        $this->postJson('/api/consultations/send-email', [
            'consultation_id' => 'cons-pending-only',
            'event_type' => 'response',
        ])->assertOk()->assertJson([
            'success' => false,
            'status' => 'not_responded',
        ]);

        $this->postJson('/api/consultations/send-email', [
            'consultation_id' => 'cons-missing-999',
            'event_type' => 'entry',
        ])->assertOk()->assertJson([
            'success' => false,
            'status' => 'not_found',
        ]);

        Mail::assertNothingSent();
    }
}
