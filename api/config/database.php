<?php

use Illuminate\Support\Str;

// if (env('DB_REQUIRE_SSL', false) && env('DB_CONNECTION') === 'mysql') {
//     $sslCa = env('MYSQL_ATTR_SSL_CA');
//     if (!extension_loaded('pdo_mysql') || !defined('PDO::MYSQL_ATTR_SSL_VERIFY_SERVER_CERT') || !$sslCa || !is_readable($sslCa)) {
//         throw new RuntimeException('DB_REQUIRE_SSL requires PDO MySQL with certificate verification and a readable MYSQL_ATTR_SSL_CA certificate.');
//     }
// }

if (env('DB_REQUIRE_SSL', false) && env('DB_CONNECTION') === 'mysql') {
    $sslCa = env('MYSQL_ATTR_SSL_CA');
    $problems = [];

    if (!extension_loaded('pdo_mysql')) {
        $problems[] = 'pdo_mysql extension is not loaded';
    }
    if (!defined('PDO::MYSQL_ATTR_SSL_VERIFY_SERVER_CERT')) {
        $problems[] = 'PDO::MYSQL_ATTR_SSL_VERIFY_SERVER_CERT is not defined';
    }
    if (!$sslCa) {
        $problems[] = 'MYSQL_ATTR_SSL_CA is not set';
    } elseif (!is_readable($sslCa)) {
        $problems[] = 'CA file is not readable at ' . $sslCa;
    }

    if ($problems) {
        throw new RuntimeException('DB_REQUIRE_SSL check failed: ' . implode('; ', $problems));
    }
}

return [

    'default' => env('DB_CONNECTION', 'sqlite'),

    'connections' => [

        'sqlite' => [
            'driver' => 'sqlite',
            'url' => env('DB_URL'),
            'database' => env('DB_DATABASE', database_path('database.sqlite')),
            'prefix' => '',
            'foreign_key_constraints' => env('DB_FOREIGN_KEYS', true),
        ],

        'mysql' => [
            'driver' => 'mysql',
            'url' => env('DB_URL'),
            'host' => env('DB_HOST', '127.0.0.1'),
            'port' => env('DB_PORT', '3306'),
            'database' => env('DB_DATABASE', env('DB_NAME', 'memo_system')),
            'username' => env('DB_USERNAME', 'root'),
            'password' => env('DB_PASSWORD', ''),
            'unix_socket' => env('DB_SOCKET', ''),
            'charset' => env('DB_CHARSET', 'utf8mb4'),
            'collation' => env('DB_COLLATION', 'utf8mb4_unicode_ci'),
            'prefix' => '',
            'prefix_indexes' => true,
            'strict' => true,
            'engine' => null,
            'options' => extension_loaded('pdo_mysql') ? array_filter([
                (defined('Pdo\Mysql::ATTR_SSL_CA') ? Pdo\Mysql::ATTR_SSL_CA : (defined('PDO::MYSQL_ATTR_SSL_CA') ? PDO::MYSQL_ATTR_SSL_CA : null)) => env('MYSQL_ATTR_SSL_CA'),
                (defined('PDO::MYSQL_ATTR_SSL_VERIFY_SERVER_CERT') ? PDO::MYSQL_ATTR_SSL_VERIFY_SERVER_CERT : null) => env('DB_REQUIRE_SSL', false) ? true : null,
            ]) : [],
        ],

    ],

    'migrations' => [
        'table' => 'migrations',
        'update_date_on_publish' => true,
    ],

];
