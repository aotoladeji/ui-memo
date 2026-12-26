<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class RequirePasswordChange
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();

        if ($user && $user->must_change_password) {
            // Match by suffix so the rule survives hosting at the root (/api/v1/...)
            // or under any path prefix a reverse proxy adds.
            $allowed = ['auth/change-password', 'auth/me', 'auth/logout'];
            $path = $request->path();

            $isAllowed = collect($allowed)
                ->contains(fn ($suffix) => $path === $suffix || str_ends_with($path, "/{$suffix}"));

            if (! $isAllowed) {
                return response()->json([
                    'message' => 'You must change your password before accessing other features.',
                    'must_change_password' => true,
                ], 403);
            }
        }

        return $next($request);
    }
}