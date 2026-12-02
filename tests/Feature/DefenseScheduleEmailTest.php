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

    /**
     * Ensure defense schedule email includes auto-loaded advisors, ketua penguji, and multiple examiners in order.
     */
    public function test_defense_schedule_email_renders_advisors_ketua_and_multiple_examiners(): void
    {
        Mail::fake();

        $payload = [
            'email' => 'zaqilla@gmail.com',
            'mhs_nama' => 'ZAQILLA SAHIL',
            'mhs_nim' => '09010282428029',
            'prodi' => 'D3 Manajemen Informatika',
            'judul' => 'Perancangan Sistem Informasi',
            'jenis_sidang' => 'Sidang Akhir',
            'tanggal' => '2026-12-10',
            'waktu_mulai' => '09:00',
            'waktu_selesai' => '10:30',
            'ruangan' => 'Ruang Sidang MI',
            'pembimbing1_nama' => 'Dr. Abdiansah, S.Kom., M.Cs.',
            'pembimbing2_nama' => 'Rusdi Efendi, S.Pd., M.Kom.',
            'ketua_penguji_nama' => 'Dr. Deris Stiawan, M.T., Ph.D.',
            'penguji_list' => [
                'Willy, S.Kom., M.Kom.',
                'Iin Seprina, M.Kom.',
            ],
            'is_update' => false,
        ];

        $response = $this->postJson('/api/defense-schedules/send-email', $payload);

        $response->assertOk()->assertJson([
            'success' => true,
            'status' => 'sent',
            'email' => 'zaqilla@gmail.com',
        ]);

        Mail::assertSent(DefenseScheduleMail::class, function (DefenseScheduleMail $mail): bool {
            $rendered = $mail->render();
            $dp1Pos = strpos($rendered, 'Dosen Pembimbing 1');
            $dp2Pos = strpos($rendered, 'Dosen Pembimbing 2');
            $ketuaPos = strpos($rendered, 'Ketua Penguji');
            $p1Pos = strpos($rendered, 'Penguji 1');
            $p2Pos = strpos($rendered, 'Penguji 2');

            return $mail->pembimbing1 === 'Dr. Abdiansah, S.Kom., M.Cs.'
                && $mail->pembimbing2 === 'Rusdi Efendi, S.Pd., M.Kom.'
                && $mail->pengujiList === ['Willy, S.Kom., M.Kom.', 'Iin Seprina, M.Kom.']
                && $dp1Pos !== false
                && $dp2Pos !== false && $dp2Pos > $dp1Pos
                && $ketuaPos !== false && $ketuaPos > $dp2Pos
                && $p1Pos !== false && $p1Pos > $ketuaPos
                && $p2Pos !== false && $p2Pos > $p1Pos
                && str_contains($rendered, 'Willy, S.Kom., M.Kom.')
                && str_contains($rendered, 'Iin Seprina, M.Kom.');
        });
    }
}
