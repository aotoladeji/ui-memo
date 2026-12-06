<?php

namespace Tests\Feature;

use PHPUnit\Framework\Attributes\PreserveGlobalState;
use PHPUnit\Framework\Attributes\RunInSeparateProcess;
use Tests\TestCase;

class WasmerDatabaseConfigurationTest extends TestCase
{
    #[RunInSeparateProcess]
    #[PreserveGlobalState(false)]
    public function test_mysql_uses_wasmer_database_name_unless_db_database_is_set(): void
    {
        unset($_ENV['DB_DATABASE'], $_SERVER['DB_DATABASE']);
        putenv('DB_DATABASE');
        $_ENV['DB_NAME'] = 'wasmer_database';

        $config = require config_path('database.php');
        $this->assertSame('wasmer_database', $config['connections']['mysql']['database']);

        $_ENV['DB_DATABASE'] = 'explicit_database';
        $config = require config_path('database.php');
        $this->assertSame('explicit_database', $config['connections']['mysql']['database']);
    }

    #[RunInSeparateProcess]
    #[PreserveGlobalState(false)]
    public function test_required_mysql_tls_rejects_missing_ca(): void
    {
        $_SERVER['DB_CONNECTION'] = $_ENV['DB_CONNECTION'] = 'mysql';
        $_ENV['DB_REQUIRE_SSL'] = 'true';
        $_ENV['MYSQL_ATTR_SSL_CA'] = __DIR__.'/missing-database-ca.pem';

        $this->expectException(\RuntimeException::class);
        $this->expectExceptionMessage('DB_REQUIRE_SSL requires PDO MySQL');
        require config_path('database.php');
    }
}
