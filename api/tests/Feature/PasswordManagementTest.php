<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Auth\Notifications\ResetPassword;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Password;
use Tests\TestCase;

class PasswordManagementTest extends TestCase
{
    use RefreshDatabase;

    private function user(bool $active = true): User
    {
        return User::forceCreate([
            'staff_no' => 'TEST01',
            'name' => 'Test User',
            'email' => 'user@example.test',
            'password' => 'OldPassword1!',
            'role' => 'staff',
            'is_active' => $active,
            'must_change_password' => true,
        ]);
    }

    public function test_login_identifier_is_case_insensitive_but_password_is_not(): void
    {
        $user = $this->user();
        foreach (['USER@EXAMPLE.TEST', 'UsEr@Example.Test', 'test01', 'TeSt01'] as $identifier) {
            $this->postJson('/api/v1/auth/login', ['email' => $identifier, 'password' => 'OldPassword1!'])
                ->assertOk()->assertJsonPath('user.id', $user->id);
        }

        $this->postJson('/api/v1/auth/login', ['email' => 'TEST01', 'password' => 'oldpassword1!'])
            ->assertUnprocessable();
        $user->update(['is_active' => false]);
        $this->postJson('/api/v1/auth/login', ['email' => 'test01', 'password' => 'OldPassword1!'])
            ->assertUnprocessable();
    }

    public function test_reset_request_does_not_disclose_account_and_sends_link_to_active_user(): void
    {
        Notification::fake();
        $user = $this->user();
        $response = $this->postJson('/api/v1/auth/forgot-password', ['email' => $user->email])->assertOk();
        $this->postJson('/api/v1/auth/forgot-password', ['email' => 'missing@example.test'])
            ->assertOk()->assertExactJson($response->json());
        Notification::assertSentTo($user, ResetPassword::class, function ($notification) use ($user) {
            $url = $notification->toMail($user)->actionUrl;
            return str_starts_with($url, config('app.frontend_url').'/reset-password?')
                && str_contains($url, 'token=') && str_contains($url, 'email=user%40example.test');
        });
    }

    public function test_reset_requires_valid_token_and_revokes_sessions(): void
    {
        $user = $this->user();
        $user->createToken('existing');
        $token = Password::createToken($user);
        $payload = ['email' => $user->email, 'token' => 'invalid', 'password' => 'NewPassword1!', 'password_confirmation' => 'NewPassword1!'];
        $this->postJson('/api/v1/auth/reset-password', $payload)->assertUnprocessable();
        $this->postJson('/api/v1/auth/reset-password', [...$payload, 'token' => $token, 'password' => 'weak', 'password_confirmation' => 'weak'])->assertUnprocessable();
        $this->postJson('/api/v1/auth/reset-password', [...$payload, 'token' => $token])->assertOk();
        $this->assertTrue(Hash::check('NewPassword1!', $user->fresh()->password));
        $this->assertFalse($user->fresh()->must_change_password);
        $this->assertCount(0, $user->tokens);
        $this->postJson('/api/v1/auth/reset-password', [...$payload, 'token' => $token])->assertUnprocessable();
    }

    public function test_inactive_user_cannot_reset_password(): void
    {
        Notification::fake();
        $user = $this->user(false);
        $token = Password::createToken($user);
        $this->postJson('/api/v1/auth/forgot-password', ['email' => $user->email])->assertOk();
        Notification::assertNothingSent();
        $this->postJson('/api/v1/auth/reset-password', [
            'email' => $user->email, 'token' => $token,
            'password' => 'NewPassword1!', 'password_confirmation' => 'NewPassword1!',
        ])->assertUnprocessable();
    }

    public function test_password_change_flag_survives_reload_until_password_changed(): void
    {
        $user = $this->user();
        $token = $user->createToken('test')->plainTextToken;
        $this->withToken($token)->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('must_change_password', true);
        $this->withToken($token)->getJson('/api/v1/units')->assertForbidden();
        $this->withToken($token)->postJson('/api/v1/auth/change-password', [
            'current_password' => 'OldPassword1!',
            'new_password' => 'NewPassword1!',
            'new_password_confirmation' => 'NewPassword1!',
        ])->assertOk();
        $this->withToken($token)->getJson('/api/v1/auth/me')->assertJsonPath('must_change_password', false);
    }
}
