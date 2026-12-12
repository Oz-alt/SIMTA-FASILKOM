<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Attachment;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

class ConsultationNotificationMail extends Mailable
{
    use Queueable, SerializesModels;

    /**
     * Create a new consultation notification message instance.
     */
    public function __construct(
        public string $eventType,
        public string $recipientName,
        public string $mhsNama,
        public string $mhsNim,
        public string $dosenNama,
        public string $pembimbingLabel,
        public string $babTopik,
        public string $tanggal,
        public string $waktu,
        public string $metodeLabel,
        public string $statusLabel = 'Menunggu Tanggapan',
        public string $catatanMahasiswa = '',
        public string $masukanDosen = '',
        public string $actionUrl = '',
    ) {}

    /**
     * Get the message envelope.
     */
    public function envelope(): Envelope
    {
        $subject = $this->eventType === 'entry'
            ? "Pengajuan Bimbingan Baru: {$this->mhsNama} ({$this->mhsNim}) — SIMONITA FASILKOM UNSRI"
            : "Tanggapan Bimbingan ({$this->statusLabel}) — SIMONITA FASILKOM UNSRI";

        return new Envelope(
            subject: $subject,
        );
    }

    /**
     * Get the message content definition.
     */
    public function content(): Content
    {
        return new Content(
            view: 'emails.consultation-notification',
            with: [
                'eventType' => $this->eventType,
                'recipientName' => $this->recipientName,
                'mhsNama' => $this->mhsNama,
                'mhsNim' => $this->mhsNim,
                'dosenNama' => $this->dosenNama,
                'pembimbingLabel' => $this->pembimbingLabel,
                'babTopik' => $this->babTopik,
                'tanggal' => $this->tanggal,
                'waktu' => $this->waktu,
                'metodeLabel' => $this->metodeLabel,
                'statusLabel' => $this->statusLabel,
                'catatanMahasiswa' => $this->catatanMahasiswa,
                'masukanDosen' => $this->masukanDosen,
                'actionUrl' => $this->actionUrl,
            ],
        );
    }

    /**
     * Get the attachments for the message.
     *
     * @return array<int, Attachment>
     */
    public function attachments(): array
    {
        return [];
    }
}

