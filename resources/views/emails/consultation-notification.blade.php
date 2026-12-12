<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{{ $eventType === 'entry' ? 'Pengajuan Bimbingan Baru' : 'Tanggapan Bimbingan TA' }} - SIMONITA FASILKOM UNSRI</title>
  <style>
    body {
      margin: 0;
      padding: 0;
      background-color: #f1f5f9;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      color: #1e293b;
      -webkit-font-smoothing: antialiased;
    }
    .wrapper {
      width: 100%;
      background-color: #f1f5f9;
      padding: 28px 12px;
    }
    .main {
      background-color: #ffffff;
      margin: 0 auto;
      max-width: 600px;
      border-radius: 16px;
      border: 1px solid #e2e8f0;
      overflow: hidden;
      box-shadow: 0 10px 25px -5px rgba(15, 23, 42, 0.06);
    }
    .header {
      background: linear-gradient(135deg, #0b1f3a 0%, #173865 100%);
      padding: 24px 28px;
      text-align: center;
      border-bottom: 4px solid #facc15;
    }
    .header h1 {
      margin: 0;
      color: #ffffff;
      font-size: 19px;
      font-weight: 800;
      letter-spacing: 0.5px;
      text-transform: uppercase;
    }
    .header p {
      margin: 6px 0 0 0;
      color: #cbd5e1;
      font-size: 11px;
      letter-spacing: 0.7px;
      text-transform: uppercase;
    }
    .content {
      padding: 28px;
    }
    .badge {
      display: inline-block;
      padding: 5px 12px;
      border-radius: 9999px;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      margin-bottom: 12px;
    }
    .badge-entry {
      background-color: #e0e7ff;
      color: #3730a3;
    }
    .badge-approved {
      background-color: #d1fae5;
      color: #065f46;
    }
    .badge-revision {
      background-color: #fef3c7;
      color: #92400e;
    }
    .badge-rejected {
      background-color: #ffe4e6;
      color: #9f1239;
    }
    .greeting {
      font-size: 16px;
      font-weight: 700;
      color: #0f172a;
      margin: 0 0 10px 0;
    }
    .lead {
      font-size: 14px;
      line-height: 1.6;
      color: #334155;
      margin: 0 0 20px 0;
    }
    .detail-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 20px;
      font-size: 13px;
    }
    .detail-table td {
      padding: 9px 12px;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: top;
    }
    .detail-table td.label {
      width: 36%;
      font-weight: 700;
      color: #475569;
      background-color: #f8fafc;
    }
    .detail-table td.value {
      color: #0f172a;
      font-weight: 600;
    }
    .note-box {
      background-color: #f8fafc;
      border: 1px solid #e2e8f0;
      border-left: 4px solid #1d4ed8;
      border-radius: 8px;
      padding: 13px 15px;
      margin-bottom: 20px;
      font-size: 13px;
      line-height: 1.55;
      color: #1e293b;
    }
    .cta-wrap {
      text-align: center;
      margin: 22px 0 6px 0;
    }
    .cta-btn {
      display: inline-block;
      background-color: #1d4ed8;
      color: #ffffff !important;
      text-decoration: none;
      font-size: 13px;
      font-weight: 700;
      padding: 11px 22px;
      border-radius: 10px;
    }
    .footer {
      background-color: #f8fafc;
      border-top: 1px solid #e2e8f0;
      padding: 16px 28px;
      text-align: center;
      font-size: 11px;
      color: #64748b;
    }
  </style>
</head>
<body>
  @php
    $normalizedStatus = strtolower($statusLabel);
    $badgeClass = $eventType === 'entry'
      ? 'badge-entry'
      : (str_contains($normalizedStatus, 'setuju')
          ? 'badge-approved'
          : (str_contains($normalizedStatus, 'tolak') ? 'badge-rejected' : 'badge-revision'));
  @endphp
  <div class="wrapper">
    <div class="main">
      <div class="header">
        <h1>SIMONITA FASILKOM UNSRI</h1>
        <p>Sistem Monitoring Tugas Akhir &bull; Prodi D3 Manajemen Informatika</p>
      </div>

      <div class="content">
        <span class="badge {{ $badgeClass }}">
          {{ $eventType === 'entry' ? 'Pengajuan Bimbingan Baru' : $statusLabel }}
        </span>

        <p class="greeting">Halo, {{ $recipientName }}</p>

        @if ($eventType === 'entry')
          <p class="lead">
            Mahasiswa bimbingan Anda telah mengajukan entri bimbingan Tugas Akhir baru melalui portal SIMONITA dan menunggu validasi/tanggapan Anda.
          </p>
        @else
          <p class="lead">
            Dosen Pembimbing Anda (<strong>{{ $dosenNama }}</strong>) telah memberikan validasi/tanggapan pada sesi bimbingan Tugas Akhir Anda dengan status <strong>{{ $statusLabel }}</strong>.
          </p>
        @endif

        <table class="detail-table">
          <tr>
            <td class="label">Mahasiswa</td>
            <td class="value">{{ $mhsNama }} ({{ $mhsNim }})</td>
          </tr>
          <tr>
            <td class="label">Pembimbing</td>
            <td class="value">{{ $dosenNama }} &mdash; {{ $pembimbingLabel }}</td>
          </tr>
          <tr>
            <td class="label">Topik / Bab</td>
            <td class="value">{{ $babTopik }}</td>
          </tr>
          <tr>
            <td class="label">Tanggal &amp; Waktu</td>
            <td class="value">{{ $tanggal }} @if ($waktu !== '') &bull; {{ $waktu }} WIB @endif</td>
          </tr>
          <tr>
            <td class="label">Metode</td>
            <td class="value">{{ $metodeLabel }}</td>
          </tr>
          <tr>
            <td class="label">Status</td>
            <td class="value">{{ $statusLabel }}</td>
          </tr>
        </table>

        @if ($eventType === 'entry' && $catatanMahasiswa !== '')
          <div class="note-box">
            <strong>Catatan / Progres Mahasiswa:</strong><br>
            {{ $catatanMahasiswa }}
          </div>
        @endif

        @if ($eventType === 'response' && $masukanDosen !== '')
          <div class="note-box">
            <strong>Masukan Dosen Pembimbing:</strong><br>
            {{ $masukanDosen }}
          </div>
        @endif

        @if ($actionUrl !== '')
          <div class="cta-wrap">
            <a href="{{ $actionUrl }}" class="cta-btn">
              {{ $eventType === 'entry' ? 'Buka Halaman Validasi Bimbingan' : 'Lihat Kartu & Riwayat Bimbingan' }}
            </a>
          </div>
        @endif
      </div>

      <div class="footer">
        Email ini dikirim secara otomatis oleh SIMONITA FASILKOM UNSRI.<br>
        Mohon tidak membalas langsung ke alamat email pengirim ini.
      </div>
    </div>
  </div>
</body>
</html>

