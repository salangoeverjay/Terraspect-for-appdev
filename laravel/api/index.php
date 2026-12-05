<?php

/**
 * Vercel entry point (vercel-php runtime).
 *
 * Vercel's filesystem is read-only except /tmp, so Laravel's storage folder
 * is moved there and its sub-folders are created on each cold start.
 */
$storage = '/tmp/storage';

foreach (['app/public', 'framework/cache/data', 'framework/sessions', 'framework/views', 'logs', 'fonts'] as $folder) {
    if (! is_dir("{$storage}/{$folder}")) {
        mkdir("{$storage}/{$folder}", 0755, true);
    }
}

$_ENV['LARAVEL_STORAGE_PATH'] = $storage;
putenv("LARAVEL_STORAGE_PATH={$storage}");

// Run as if served from public/index.php. Otherwise Symfony treats /api as the
// script's base path and strips it, so the routes in routes/api.php would 404.
$_SERVER['SCRIPT_FILENAME'] = __DIR__.'/../public/index.php';
$_SERVER['SCRIPT_NAME'] = '/index.php';
$_SERVER['PHP_SELF'] = '/index.php';

require __DIR__.'/../public/index.php';
