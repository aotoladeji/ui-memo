<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class RequirePasswordChange
{
    /**
     * Handle an incoming request and block users who must change their password
     * from accessing protected routes except the password change endpoint.
     */
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        
        if ($user && $user->must_change_password) {
            // Allow only the change-password endpoint
            if (!$request->is('api/v1/auth/change-password', 'api/v1/auth/me', 'api/v1/auth/logout')) {
                return response()->json([
                    'message' => 'You must change your password before accessing other features.',
                    'must_change_password' => true
                ], 403);
            }
        }
        
        return $next($request);
    }
}
