<?php

namespace Tests\Feature;

use App\Mail\DefenseScheduleMail;
use App\Support\MailConfigValidator;
use Illuminate\Support\Facades\Mail;
use RuntimeException;
use Tests\TestCase;

class DefenseScheduleEmailTest extends TestCase
{
    /**
     * Ensure defense schedule email endpoint dispatches official mailable when active email is provided.
     */
    public function test_defense_schedule_email_dispatches_mailable_for_active_email(): void
    {
        Mail::fake();

        $payload = [
            'email' => 'mahasiswa.aktif@gmail.com',
            'mhs_nama' => 'Muhammad Rizky Elpariza',
            'mhs_nim' => '09010282428031',
            'prodi' => 'D3 Manajemen Informatika',
            'judul' => 'Sistem Monitoring Tugas Akhir Terpadu',
            'jenis_sidang' => 'Seminar Proposal',
            'tanggal' => '2026-12-05',
            'waktu_mulai' => '09:00',
            'waktu_selesai' => '10:30',
            'ruangan' => 'Ruang Sidang MI',
            'ketua_penguji_nama' => 'Dr. Abdiansah, S.Kom., M.Cs.',
            'is_update' => false,
        ];

        $response = $this->postJson('/api/defense-schedules/send-email', $payload);

        $response->assertOk()
            ->assertJson([
                'success' => true,
                'status' => 'sent',
                'email' => 'mahasiswa.aktif@gmail.com',
            ]);

        Mail::assertSent(DefenseScheduleMail::class, function (DefenseScheduleMail $mail) use ($payload): bool {
            return $mail->hasTo($payload['email'])
                && $mail->mhsNim === $payload['mhs_nim']
                && $mail->jenisSidang === $payload['jenis_sidang'];
        });
    }

    /**
     * Ensure student.unsri.ac.id placeholder domain is rejected cleanly.
     */
    public function test_defense_schedule_email_rejects_student_unsri_domain(): void
    {
        $response = $this->postJson('/api/defense-schedules/send-email', [
            'email' => '09010282428031@student.unsri.ac.id',
            'mhs_nama' => 'Muhammad Rizky Elpariza',
            'mhs_nim' => '09010282428031',
            'jenis_sidang' => 'Seminar Proposal',
            'tanggal' => '2026-12-05',
            'waktu_mulai' => '09:00',
            'waktu_selesai' => '10:30',
            'ruangan' => 'Ruang Sidang MI',
        ]);

        $response->assertOk()
            ->assertJson([
                'success' => false,
                'status' => 'invalid_domain',
            ]);
    }

    /**
     * Ensure MailConfigValidator rejects log/unconfigured SMTP drivers when enforced in production.
     */
    public function test_mail_config_validator_blocks_silent_log_and_incomplete_smtp_configs(): void
    {
        config(['mail.default' => 'log']);

        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage("Driver email server masih 'log'");

        MailConfigValidator::ensureReady(true);
    }

    /**
     * Ensure incomplete SMTP configuration raises an explicit error.
     */
    public function test_mail_config_validator_blocks_default_localhost_smtp(): void
    {
        config([
            'mail.default' => 'smtp',
            'mail.mailers.smtp.host' => '127.0.0.1',
            'mail.mailers.smtp.username' => '',
        ]);

        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('Server SMTP belum dikonfigurasi secara lengkap');

        MailConfigValidator::ensureReady(true);
    }
}
