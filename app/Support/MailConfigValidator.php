<?php

namespace App\Support;

use RuntimeException;

class MailConfigValidator
{
    /**
     * Ensure an actual outbound mail transport is configured outside automated test runs.
     */
    public static function ensureReady(bool $enforceEvenInTesting = false): void
    {
        $mailer = strtolower(trim((string) config('mail.default', 'log')));

        if (($enforceEvenInTesting || ! app()->environment('testing')) && in_array($mailer, ['log', 'array', ''], true)) {
            throw new RuntimeException(
                "Driver email server masih '{$mailer}' di file .env (MAIL_MAILER belum diatur ke smtp atau sendmail). Email hanya dicatat ke laravel.log dan belum dikirim ke kotak masuk."
            );
        }

        if ($mailer === 'smtp') {
            $smtpHost = trim((string) config('mail.mailers.smtp.host', ''));
            $smtpUser = trim((string) config('mail.mailers.smtp.username', ''));

            if ($smtpHost === '' || $smtpUser === '' || $smtpHost === '127.0.0.1') {
                throw new RuntimeException(
                    'Server SMTP belum dikonfigurasi secara lengkap di file .env (MAIL_HOST / MAIL_USERNAME masih kosong atau default 127.0.0.1).'
                );
            }
        }
    }
}
