<?php
/** Hands the contact page a fresh puzzle. See form-guard.php. */
require __DIR__ . '/form-guard.php';

header('Content-Type: application/json');
header('Cache-Control: no-store');
header('X-LiteSpeed-Cache-Control: no-cache');

$puzzle = hmg_puzzle();
if ($puzzle === null) {
    http_response_code(503);
    error_log('helpmegator form check: private folder not usable, form is sending without it');
}
echo json_encode($puzzle);
