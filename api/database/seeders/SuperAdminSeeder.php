<?php

namespace Database\Seeders;

use App\Models\User;
use Illuminate\Database\Seeder;

class SuperAdminSeeder extends Seeder
{
    public function run(): void
    {
        if (User::where('email', 'sa001@ui.edu.ng')->exists()) {
            return;
        }

        $password = env('SUPERADMIN_INITIAL_PASSWORD');
        if (!$password) {
            throw new \RuntimeException('Set SUPERADMIN_INITIAL_PASSWORD before creating the super administrator.');
        }

        User::forceCreate([
                'email' => 'sa001@ui.edu.ng',
                'staff_no' => 'SA001',
                'name' => 'System Super Admin',
                'password' => $password,
                'role' => 'super_admin',
                'title' => 'Super Administrator',
                'unit_id' => null,
                'is_executive' => false,
                'can_send_global_broadcast' => true,
                'is_active' => true,
                'must_change_password' => true,
            ]);
    }
}
