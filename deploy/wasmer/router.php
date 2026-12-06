<?php

$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
if (!is_string($path)) {
    http_response_code(400);
    return true;
}

$path = rawurldecode($path);
$public = realpath($_SERVER['DOCUMENT_ROOT']);
if ($path === '/api' || str_starts_with($path, '/api/') || $path === '/up') {
    require $public.'/index.php';
    return true;
}

$file = realpath($public.$path);
if ($file !== false && str_starts_with($file, $public.DIRECTORY_SEPARATOR) && is_file($file)) {
    $relative = substr($file, strlen($public) + 1);
    $segments = preg_split('~[\\\\/]~', $relative);
    if (strtolower(pathinfo($file, PATHINFO_EXTENSION)) !== 'php'
        && !array_filter($segments, fn ($segment) => str_starts_with($segment, '.'))) {
        return false;
    }
    http_response_code(404);
    return true;
}

if (!in_array($_SERVER['REQUEST_METHOD'], ['GET', 'HEAD'], true) || pathinfo($path, PATHINFO_EXTENSION) !== '') {
    http_response_code(404);
    return true;
}

header('Content-Type: text/html; charset=UTF-8');
readfile($public.'/index.html');
return true;
