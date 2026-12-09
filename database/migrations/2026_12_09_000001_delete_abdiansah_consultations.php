<?php

use App\Support\SimtaTableSchema;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    private const ABDIANSAH_NIP = '198410012009121005';

    /**
     * Delete only Dr. Abdiansah's thesis consultation records and matching realtime events
     * so he can re-enter consultations from scratch without affecting other lecturers or advisor assignments.
     */
    public function up(): void
    {
        if (! Schema::hasTable('thesis_consultations')) {
            return;
        }

        $deletedIds = [];
        $rows = DB::table('thesis_consultations')->get(['id', 'dosen_nip', 'dosen_nama']);

        foreach ($rows as $row) {
            $nip = trim((string) ($row->dosen_nip ?? ''));
            $namaLower = strtolower(trim((string) ($row->dosen_nama ?? '')));

            $isAbdiansah = $nip === self::ABDIANSAH_NIP
                || ($nip === '' && str_contains($namaLower, 'abdiansah'));

            if ($isAbdiansah && trim((string) $row->id) !== '') {
                $deletedIds[] = (string) $row->id;
            }
        }

        if ($deletedIds === []) {
            return;
        }

        DB::table('thesis_consultations')->whereIn('id', $deletedIds)->delete();

        $deletedLookup = array_fill_keys($deletedIds, true);

        if (Schema::hasTable('simta_realtime_events')) {
            $events = DB::table('simta_realtime_events')->get(['id', 'payload']);
            $eventIdsToDelete = [];

            foreach ($events as $event) {
                $payload = is_string($event->payload)
                    ? json_decode($event->payload, true)
                    : (array) $event->payload;

                if (! is_array($payload)) {
                    continue;
                }

                $consId = trim((string) (
                    $payload['consultation']['id']
                    ?? $payload['notif']['consultation_id']
                    ?? $payload['consultation_id']
                    ?? ''
                ));

                if ($consId !== '' && isset($deletedLookup[$consId])) {
                    $eventIdsToDelete[] = $event->id;
                }
            }

            if ($eventIdsToDelete !== []) {
                DB::table('simta_realtime_events')->whereIn('id', $eventIdsToDelete)->delete();
            }
        }

        SimtaTableSchema::invalidateTableCache('thesis_consultations');
    }

    /**
     * Deleted consultation entries cannot be restored automatically.
     */
    public function down(): void {}
};

