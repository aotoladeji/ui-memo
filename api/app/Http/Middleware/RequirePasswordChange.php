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
            $allowedRoutes = [
                'memo/api/v1/auth/change-password',
                'memo/api/v1/auth/me',
                'memo/api/v1/auth/logout',
            ];

            if (!in_array($request->path(), $allowedRoutes, true)) {
                return response()->json([
                    'message' => 'You must change your password before accessing other features.',
                    'must_change_password' => true,
                ], 403);
            }
        }

        return $next($request);
    }
}