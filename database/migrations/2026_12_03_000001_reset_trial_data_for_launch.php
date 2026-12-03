<?php

use Database\Seeders\CleanLaunchSeeder;
use Illuminate\Database\Migrations\Migration;

return new class extends Migration
{
    /**
     * Run the one-time pre-launch reset to clear trial data back to clean defaults.
     */
    public function up(): void
    {
        CleanLaunchSeeder::resetLiveDatabaseToDefault();
    }

    /**
     * Deleted trial data cannot be restored automatically.
     */
    public function down(): void {}
};
