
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
            // Allow password change, account details and logout.
            $allowedRoutes = [
                'v1/auth/change-password',
                'v1/auth/me',
                'v1/auth/logout',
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
