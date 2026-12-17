<?php
/**
 * DMR RESTful API v1 (Prototype Backend)
 * Implements API-First endpoints defined in REQUIREMENTS.md
 * Storage: JSON file (data/store.json) seeded from samples/sample_data.json
 * Note: Replace JsonRepository with SqlServerMapper (see SqlServerMapper.example.php) for production SQL Server.
 */

declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Auth-Token, X-HTTP-Method-Override, X-Demo-Role, X-Demo-User');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

require_once __DIR__ . DIRECTORY_SEPARATOR . 'ScriptureApiClient.php';

$rootDir = dirname(__DIR__, 2);
$dataDir = $rootDir . DIRECTORY_SEPARATOR . 'data';
$storeFile = $dataDir . DIRECTORY_SEPARATOR . 'store.json';
$seedFile = $rootDir . DIRECTORY_SEPARATOR . 'samples' . DIRECTORY_SEPARATOR . 'sample_data.json';
$configFile = $dataDir . DIRECTORY_SEPARATOR . 'config.json';
$overlayFile = $dataDir . DIRECTORY_SEPARATOR . 'scripture_overlay.json';

if (!is_dir($dataDir)) {
    mkdir($dataDir, 0777, true);
}

function defaultIntegrationConfig(): array {
    return [
        'data_source' => 'local', // 'local' | 'scripture_api'
        'scripture' => [
            'base_url' => 'https://scripture.dhammakaya.network',
            'auth_type' => 'apikey_header', // 'none' | 'apikey_header' | 'bearer' | 'apikey_query' | 'basic' | 'cookie'
            'auth_header' => 'ApiKey',
            'api_key' => '',
            'username' => '',
            'password' => '',
            'timeout_seconds' => 15,
            'verify_ssl' => true,
            'default_page_size' => 30,
            'order_by' => 'IdDesc'
        ],
        'google_auth' => [
            'enabled' => true,
            'client_id' => '',
            'allow_local_admin_fallback' => true
        ]
    ];
}

function loadIntegrationConfig(string $configFile): array {
    $defaults = defaultIntegrationConfig();
    if (!file_exists($configFile)) {
        return $defaults;
    }
    $decoded = json_decode((string)file_get_contents($configFile), true);
    if (!is_array($decoded)) {
        return $defaults;
    }
    $merged = $defaults;
    if (in_array($decoded['data_source'] ?? '', ['local', 'scripture_api'], true)) {
        $merged['data_source'] = $decoded['data_source'];
    }
    if (isset($decoded['scripture']) && is_array($decoded['scripture'])) {
        $merged['scripture'] = array_merge($defaults['scripture'], $decoded['scripture']);
    }
    if (isset($decoded['google_auth']) && is_array($decoded['google_auth'])) {
        $merged['google_auth'] = array_merge($defaults['google_auth'], $decoded['google_auth']);
    }
    return $merged;
}

function saveIntegrationConfig(string $configFile, array $config): void {
    file_put_contents($configFile, json_encode($config, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
}

function maskSecret(string $secret): string {
    $len = strlen($secret);
    if ($len === 0) return '';
    if ($len <= 6) return str_repeat('•', $len);
    return substr($secret, 0, 3) . str_repeat('•', min(12, $len - 5)) . substr($secret, -2);
}

function publicIntegrationConfig(array $config, bool $includeAdminFields = false): array {
    $sc = $config['scripture'];
    $base = [
        'data_source' => $config['data_source'],
        'is_scripture_mode' => $config['data_source'] === 'scripture_api',
        'base_url' => $sc['base_url'],
        'auth_type' => $sc['auth_type']
    ];
    if ($includeAdminFields) {
        $base['scripture'] = [
            'base_url' => $sc['base_url'],
            'auth_type' => $sc['auth_type'],
            'auth_header' => $sc['auth_header'],
            'has_api_key' => ($sc['api_key'] ?? '') !== '',
            'api_key_masked' => maskSecret((string)($sc['api_key'] ?? '')),
            'username' => $sc['username'] ?? '',
            'has_password' => ($sc['password'] ?? '') !== '',
            'timeout_seconds' => (int)($sc['timeout_seconds'] ?? 15),
            'verify_ssl' => (bool)($sc['verify_ssl'] ?? true),
            'default_page_size' => (int)($sc['default_page_size'] ?? 30),
            'order_by' => (string)($sc['order_by'] ?? 'IdDesc')
        ];
    }
    return $base;
}

const ROLE_LEVEL_MAP = [
    'guest' => 0,
    'editor' => 1,
    'reviewer' => 2,
    'admin' => 3
];

const VALID_DUTIES = ['ผู้ปริวรรต', 'ผู้ตรวจทาน', 'ผู้แก้ไข'];

const TOKEN_SECRET = 'dmr-prototype-jwt-secret-key-2026';

function normalizeDutiesInput($raw, string $role): array {
    if ($role === 'admin') {
        return VALID_DUTIES;
    }
    if (is_array($raw)) {
        $clean = array_values(array_unique(array_filter(
            array_map(fn($x) => trim((string)$x), $raw),
            fn($x) => in_array($x, VALID_DUTIES, true)
        )));
        if (!empty($clean)) {
            return $clean;
        }
    }
    if ($role === 'reviewer') {
        return ['ผู้ตรวจทาน'];
    }
    return ['ผู้ปริวรรต', 'ผู้แก้ไข'];
}

function deriveRoleFromDuties(bool $isAdmin, array $duties): string {
    if ($isAdmin) return 'admin';
    if (in_array('ผู้ตรวจทาน', $duties, true)) return 'reviewer';
    return 'editor';
}

function verifyGoogleIdToken(string $idToken, string $expectedClientId, bool $verifySsl = true): array {
    if ($expectedClientId === '') {
        respondError(503, 'GOOGLE_NOT_CONFIGURED', 'ผู้ดูแลระบบยังไม่ได้ตั้งค่า Google OAuth Client ID');
    }
    $url = 'https://oauth2.googleapis.com/tokeninfo?id_token=' . rawurlencode($idToken);
    $raw = false;
    $httpCode = 0;

    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 12,
            CURLOPT_SSL_VERIFYPEER => $verifySsl,
            CURLOPT_SSL_VERIFYHOST => $verifySsl ? 2 : 0
        ]);
        $raw = curl_exec($ch);
        $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $curlErr = curl_error($ch);
        curl_close($ch);
        if ($raw === false) {
            respondError(502, 'GOOGLE_VERIFY_FAILED', "ไม่สามารถเชื่อมต่อ Google เพื่อตรวจสอบตัวตนได้: {$curlErr}");
        }
    } else {
        $ctx = stream_context_create([
            'http' => ['timeout' => 12, 'ignore_errors' => true],
            'ssl' => ['verify_peer' => $verifySsl, 'verify_peer_name' => $verifySsl]
        ]);
        $raw = @file_get_contents($url, false, $ctx);
        if ($raw === false) {
            respondError(502, 'GOOGLE_VERIFY_FAILED', 'ไม่สามารถเชื่อมต่อ Google เพื่อตรวจสอบตัวตนได้');
        }
        $httpCode = 200;
        if (isset($http_response_header) && is_array($http_response_header)) {
            foreach ($http_response_header as $line) {
                if (preg_match('#^HTTP/\S+\s+(\d{3})#i', $line, $hm)) {
                    $httpCode = (int)$hm[1];
                }
            }
        }
    }

    $info = json_decode((string)$raw, true);
    if ($httpCode !== 200 || !is_array($info) || empty($info['email'])) {
        respondError(401, 'INVALID_GOOGLE_TOKEN', 'โทเคนจาก Google ไม่ถูกต้องหรือหมดอายุ กรุณาลองเข้าสู่ระบบใหม่อีกครั้ง');
    }
    if (($info['aud'] ?? '') !== $expectedClientId) {
        respondError(401, 'INVALID_GOOGLE_AUDIENCE', 'Google Token ไม่ตรงกับ Client ID ของระบบนี้');
    }
    $verified = ($info['email_verified'] ?? false) === true || ($info['email_verified'] ?? '') === 'true';
    if (!$verified) {
        respondError(403, 'EMAIL_NOT_VERIFIED', 'บัญชี Google นี้ยังไม่ได้ยืนยันอีเมล');
    }
    if (isset($info['exp']) && (int)$info['exp'] < time()) {
        respondError(401, 'GOOGLE_TOKEN_EXPIRED', 'โทเคนจาก Google หมดอายุแล้ว กรุณาเข้าสู่ระบบใหม่');
    }

    return [
        'sub' => (string)($info['sub'] ?? ''),
        'email' => strtolower(trim((string)$info['email'])),
        'name' => trim((string)($info['name'] ?? '')),
        'picture' => trim((string)($info['picture'] ?? ''))
    ];
}

function defaultUsers(): array {
    $now = date('c');
    return [
        [
            'id' => 'u-1',
            'username' => 'editor1',
            'full_name' => 'สมชาย ผู้ปริวรรต',
            'email' => 'editor1@dmr.local',
            'role' => 'editor',
            'level' => 1,
            'duties' => ['ผู้ปริวรรต', 'ผู้แก้ไข'],
            'is_active' => true,
            'password_hash' => password_hash('123456', PASSWORD_DEFAULT),
            'created_at' => $now
        ],
        [
            'id' => 'u-2',
            'username' => 'reviewer1',
            'full_name' => 'ดร.สุภา ผู้ตรวจทาน',
            'email' => 'reviewer1@dmr.local',
            'role' => 'reviewer',
            'level' => 2,
            'duties' => ['ผู้ตรวจทาน', 'ผู้แก้ไข'],
            'is_active' => true,
            'password_hash' => password_hash('123456', PASSWORD_DEFAULT),
            'created_at' => $now
        ],
        [
            'id' => 'u-3',
            'username' => 'admin',
            'full_name' => 'ผู้ดูแลระบบ (Admin)',
            'email' => 'admin@dmr.local',
            'role' => 'admin',
            'level' => 3,
            'duties' => VALID_DUTIES,
            'is_active' => true,
            'password_hash' => password_hash('admin123', PASSWORD_DEFAULT),
            'created_at' => $now
        ]
    ];
}

function publicUser(array $u): array {
    $role = (string)($u['role'] ?? 'editor');
    $duties = normalizeDutiesInput($u['duties'] ?? null, $role);
    return [
        'id' => $u['id'],
        'username' => $u['username'],
        'full_name' => $u['full_name'] ?? $u['username'],
        'email' => $u['email'] ?? '',
        'role' => $role,
        'level' => ROLE_LEVEL_MAP[$role] ?? 1,
        'duties' => $duties,
        'is_admin' => ($role === 'admin'),
        'avatar_url' => $u['avatar_url'] ?? null,
        'auth_provider' => !empty($u['google_sub']) ? 'google' : (!empty($u['password_hash']) ? 'local' : 'google'),
        'is_active' => (bool)($u['is_active'] ?? true),
        'created_at' => $u['created_at'] ?? date('c')
    ];
}

function base64UrlEncode(string $data): string {
    return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
}

function base64UrlDecode(string $data): string {
    $pad = strlen($data) % 4;
    if ($pad) $data .= str_repeat('=', 4 - $pad);
    return base64_decode(strtr($data, '-_', '+/')) ?: '';
}

function issueToken(array $user): string {
    $header = base64UrlEncode(json_encode(['alg' => 'HS256', 'typ' => 'JWT']));
    $payload = base64UrlEncode(json_encode([
        'sub' => $user['id'],
        'username' => $user['username'],
        'role' => $user['role'],
        'level' => ROLE_LEVEL_MAP[$user['role']] ?? 1,
        'exp' => time() + 86400 * 7
    ]));
    $sig = base64UrlEncode(hash_hmac('sha256', "{$header}.{$payload}", TOKEN_SECRET, true));
    return "{$header}.{$payload}.{$sig}";
}

function verifyToken(string $token): ?array {
    $parts = explode('.', $token);
    if (count($parts) !== 3) return null;
    [$h, $p, $s] = $parts;
    $expected = base64UrlEncode(hash_hmac('sha256', "{$h}.{$p}", TOKEN_SECRET, true));
    if (!hash_equals($expected, $s)) return null;
    $data = json_decode(base64UrlDecode($p), true);
    if (!is_array($data) || ($data['exp'] ?? 0) < time()) return null;
    return $data;
}

function loadStore(string $storeFile, string $seedFile): array {
    if (!file_exists($storeFile)) {
        $seed = file_exists($seedFile)
            ? json_decode(file_get_contents($seedFile), true)
            : ['metadata_options' => [], 'documents' => []];
        $store = [
            'metadata_options' => $seed['metadata_options'] ?? [],
            'documents' => $seed['documents'] ?? [],
            'users' => defaultUsers(),
            'revisions' => [],
            'audit_logs' => [
                [
                    'id' => 'aud-1',
                    'actor' => 'system',
                    'role' => 'admin',
                    'entity_type' => 'system',
                    'entity_id' => 'init',
                    'action' => 'SEED_DATABASE',
                    'summary' => 'เริ่มต้นข้อมูลตัวอย่างและบัญชีผู้ใช้ตามระดับสิทธิ์ (Lv.1–3)',
                    'created_at' => date('c')
                ]
            ],
            'next_doc_id' => 1003,
            'next_page_id' => 5004,
            'next_user_id' => 4
        ];
        file_put_contents($storeFile, json_encode($store, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
        return $store;
    }
    $decoded = json_decode(file_get_contents($storeFile), true);
    $store = is_array($decoded) ? $decoded : ['metadata_options' => [], 'documents' => [], 'revisions' => [], 'audit_logs' => []];
    if (empty($store['users'])) {
        $store['users'] = defaultUsers();
        $store['next_user_id'] = 4;
        file_put_contents($storeFile, json_encode($store, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
    }
    return $store;
}

function saveStore(string $storeFile, array $store): void {
    file_put_contents($storeFile, json_encode($store, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
}

function respond(int $status, $payload = null): void {
    http_response_code($status);
    if ($status !== 204 && $payload !== null) {
        echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
    }
    exit;
}

function respondError(int $status, string $code, string $message, array $details = []): void {
    respond($status, [
        'error' => [
            'code' => $code,
            'message' => $message,
            'details' => $details
        ]
    ]);
}

function getRequestBody(): array {
    $raw = file_get_contents('php://input');
    if (!$raw) return [];
    $data = json_decode($raw, true);
    return is_array($data) ? $data : [];
}

function extractBearerToken(): string {
    $authHeader = $_SERVER['HTTP_AUTHORIZATION'] ?? ($_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '');
    if ($authHeader === '' && function_exists('getallheaders')) {
        foreach (getallheaders() as $k => $v) {
            if (strcasecmp((string)$k, 'Authorization') === 0) {
                $authHeader = (string)$v;
                break;
            }
        }
    }
    if ($authHeader === '' && function_exists('apache_request_headers')) {
        foreach (apache_request_headers() as $k => $v) {
            if (strcasecmp((string)$k, 'Authorization') === 0) {
                $authHeader = (string)$v;
                break;
            }
        }
    }
    if (preg_match('/^Bearer\s+(.+)$/i', trim($authHeader), $m)) {
        return trim($m[1]);
    }
    // Fallback custom header (never stripped by Apache/XAMPP)
    $xToken = trim((string)($_SERVER['HTTP_X_AUTH_TOKEN'] ?? ''));
    if ($xToken !== '') {
        return $xToken;
    }
    if (function_exists('getallheaders')) {
        foreach (getallheaders() as $k => $v) {
            if (strcasecmp((string)$k, 'X-Auth-Token') === 0 && trim((string)$v) !== '') {
                return trim((string)$v);
            }
        }
    }
    return '';
}

function getAuthContext(array $store): array {
    $token = extractBearerToken();
    if ($token !== '') {
        $claims = verifyToken($token);
        if ($claims !== null) {
            foreach (($store['users'] ?? []) as $u) {
                if ((string)$u['id'] === (string)($claims['sub'] ?? '') && !empty($u['is_active'])) {
                    return [
                        'id' => $u['id'],
                        'user' => $u['username'],
                        'full_name' => $u['full_name'] ?? $u['username'],
                        'role' => $u['role'],
                        'level' => ROLE_LEVEL_MAP[$u['role']] ?? 1
                    ];
                }
            }
        }
    }
    return ['id' => null, 'user' => 'guest', 'full_name' => 'บุคคลทั่วไป', 'role' => 'guest', 'level' => 0];
}

function requireRoles(array $auth, array $roles): void {
    if ($auth['role'] === 'guest') {
        respondError(401, 'UNAUTHORIZED', 'กรุณาเข้าสู่ระบบก่อนดำเนินการ');
    }
    if (!in_array($auth['role'], $roles, true)) {
        respondError(403, 'FORBIDDEN', 'สิทธิ์ของคุณไม่เพียงพอสำหรับคำสั่งนี้');
    }
}

function addAudit(array &$store, array $auth, string $entityType, string $entityId, string $action, string $summary): void {
    array_unshift($store['audit_logs'], [
        'id' => 'aud-' . uniqid(),
        'actor' => $auth['user'],
        'role' => $auth['role'],
        'entity_type' => $entityType,
        'entity_id' => $entityId,
        'action' => $action,
        'summary' => $summary,
        'created_at' => date('c')
    ]);
    $store['audit_logs'] = array_slice($store['audit_logs'], 0, 100);
}

function containsText(?string $haystack, string $needle): bool {
    if ($haystack === null || $needle === '') return false;
    return mb_stripos($haystack, $needle, 0, 'UTF-8') !== false;
}

function buildSnippet(string $text, string $query, int $radius = 55): string {
    $pos = mb_stripos($text, $query, 0, 'UTF-8');
    if ($pos === false) {
        return mb_substr($text, 0, 120, 'UTF-8');
    }
    $start = max(0, $pos - $radius);
    $length = mb_strlen($query, 'UTF-8') + ($radius * 2);
    $slice = mb_substr($text, $start, $length, 'UTF-8');
    $prefix = $start > 0 ? '...' : '';
    $suffix = ($start + $length) < mb_strlen($text, 'UTF-8') ? '...' : '';
    return $prefix . $slice . $suffix;
}

function sanitizeFootnotes($raw): array {
    if (!is_array($raw)) return [];
    $out = [];
    foreach ($raw as $item) {
        if (!is_array($item)) continue;
        $word = trim((string)($item['word'] ?? ''));
        $note = trim((string)($item['note'] ?? ''));
        if ($word === '' && $note === '') continue;
        $out[] = ['word' => $word, 'note' => $note];
    }
    return $out;
}

function formatFootnotesToText(array $footnotes): ?string {
    if (empty($footnotes)) return null;
    $lines = [];
    foreach ($footnotes as $idx => $fn) {
        $n = $idx + 1;
        if ($fn['word'] !== '' && $fn['note'] !== '') {
            $lines[] = "{$n}. \"{$fn['word']}\" — {$fn['note']}";
        } elseif ($fn['word'] !== '') {
            $lines[] = "{$n}. {$fn['word']}";
        } else {
            $lines[] = "{$n}. {$fn['note']}";
        }
    }
    return implode("\n", $lines);
}

function sanitizeLineHighlights($raw): array {
    if (!is_array($raw)) return [];
    $allowedColors = ['yellow', 'green', 'blue', 'pink', 'orange'];
    $out = [];
    foreach ($raw as $lineIdx => $spans) {
        if (!is_array($spans)) {
            $out[(int)$lineIdx] = [];
            continue;
        }
        $cleanSpans = [];
        foreach ($spans as $s) {
            if (!is_array($s)) continue;
            $start = max(0, (int)($s['start'] ?? 0));
            $end = max(0, (int)($s['end'] ?? 0));
            $color = (string)($s['color'] ?? 'yellow');
            if ($end > $start && in_array($color, $allowedColors, true)) {
                $cleanSpans[] = ['start' => $start, 'end' => $end, 'color' => $color];
            }
        }
        $out[(int)$lineIdx] = $cleanSpans;
    }
    return array_values($out);
}

function normalizeSafeMediaPath(?string $path, bool $allowExternalUrl = false): ?string {
    $raw = trim((string)$path);
    if ($raw === '') return null;
    if ($allowExternalUrl && preg_match('#^https?://[^\s<>"\']+$#i', $raw)) {
        return $raw;
    }
    $p = trim(str_replace('\\', '/', $raw), '/');
    if ($p === '') return null;
    if (str_contains($p, '..') || !str_starts_with($p, 'ms/')) {
        return null;
    }
    return $p;
}

function listImagesInFolder(string $rootDir, string $relativeFolder): array {
    $safe = normalizeSafeMediaPath($relativeFolder);
    if ($safe === null) return [];
    $msRoot = realpath($rootDir . DIRECTORY_SEPARATOR . 'ms');
    $targetDir = realpath($rootDir . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $safe));
    if (!$msRoot || !$targetDir || !is_dir($targetDir) || !str_starts_with($targetDir, $msRoot)) {
        return [];
    }
    $allowedExt = ['jpg', 'jpeg', 'png', 'webp', 'gif'];
    $files = [];
    foreach (scandir($targetDir) ?: [] as $item) {
        if ($item === '.' || $item === '..') continue;
        $full = $targetDir . DIRECTORY_SEPARATOR . $item;
        if (!is_file($full)) continue;
        $ext = strtolower(pathinfo($item, PATHINFO_EXTENSION));
        if (in_array($ext, $allowedExt, true)) {
            $files[] = $safe . '/' . $item;
        }
    }
    usort($files, fn($a, $b) => strnatcasecmp($a, $b));
    return $files;
}

function scanMediaFolders(string $rootDir): array {
    $msDir = $rootDir . DIRECTORY_SEPARATOR . 'ms';
    if (!is_dir($msDir)) return [];
    $folders = [];
    foreach (scandir($msDir) ?: [] as $entry) {
        if ($entry === '.' || $entry === '..') continue;
        $full = $msDir . DIRECTORY_SEPARATOR . $entry;
        if (!is_dir($full)) continue;
        $rel = 'ms/' . $entry;
        $files = listImagesInFolder($rootDir, $rel);
        $folders[] = [
            'folder' => $rel,
            'name' => $entry,
            'count' => count($files),
            'files' => $files
        ];
    }
    usort($folders, fn($a, $b) => strnatcasecmp($a['name'], $b['name']));
    return $folders;
}

// Parse route via query ?route=... or PATH_INFO
$route = $_GET['route'] ?? ($_SERVER['PATH_INFO'] ?? '/');
$route = '/' . trim($route, '/');
$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
if ($method === 'POST') {
    $override = strtoupper(trim((string)($_SERVER['HTTP_X_HTTP_METHOD_OVERRIDE'] ?? ($_GET['_method'] ?? ''))));
    if (in_array($override, ['PUT', 'PATCH', 'DELETE'], true)) {
        $method = $override;
    }
}
$store = loadStore($storeFile, $seedFile);
$auth = getAuthContext($store);
$integrationConfig = loadIntegrationConfig($configFile);
$isScriptureMode = ($integrationConfig['data_source'] ?? 'local') === 'scripture_api';

// GET /auth/config (public — Google Sign-In settings for Login UI)
if ($method === 'GET' && $route === '/auth/config') {
    $ga = $integrationConfig['google_auth'] ?? ['enabled' => true, 'client_id' => '', 'allow_local_admin_fallback' => true];
    respond(200, [
        'data' => [
            'google_enabled' => (bool)($ga['enabled'] ?? true),
            'google_client_id' => trim((string)($ga['client_id'] ?? '')),
            'allow_local_admin_fallback' => (bool)($ga['allow_local_admin_fallback'] ?? true),
            'valid_duties' => VALID_DUTIES
        ]
    ]);
}

// PUT /admin/auth-config (Admin only — save Google OAuth Client ID & login options)
if (($method === 'PUT' || $method === 'PATCH') && $route === '/admin/auth-config') {
    requireRoles($auth, ['admin']);
    $body = getRequestBody();
    $next = $integrationConfig;
    $ga = $next['google_auth'] ?? ['enabled' => true, 'client_id' => '', 'allow_local_admin_fallback' => true];
    if (array_key_exists('google_client_id', $body)) {
        $ga['client_id'] = trim((string)$body['google_client_id']);
    }
    if (array_key_exists('google_enabled', $body)) {
        $ga['enabled'] = (bool)$body['google_enabled'];
    }
    if (array_key_exists('allow_local_admin_fallback', $body)) {
        $ga['allow_local_admin_fallback'] = (bool)$body['allow_local_admin_fallback'];
    }
    $next['google_auth'] = $ga;
    saveIntegrationConfig($configFile, $next);
    addAudit($store, $auth, 'auth', 'google_config', 'UPDATE_GOOGLE_AUTH', 'อัปเดตการตั้งค่า Google Sign-In สำหรับเจ้าหน้าที่');
    saveStore($storeFile, $store);
    respond(200, [
        'data' => [
            'google_enabled' => (bool)$ga['enabled'],
            'google_client_id' => $ga['client_id'],
            'allow_local_admin_fallback' => (bool)$ga['allow_local_admin_fallback'],
            'valid_duties' => VALID_DUTIES
        ]
    ]);
}

// POST /auth/google (Staff-only Google Sign-In via Google ID Token)
if ($method === 'POST' && $route === '/auth/google') {
    $body = getRequestBody();
    $credential = trim((string)($body['credential'] ?? ''));
    if ($credential === '') {
        respondError(422, 'MISSING_CREDENTIAL', 'ไม่พบข้อมูลยืนยันตัวตนจาก Google');
    }
    $ga = $integrationConfig['google_auth'] ?? [];
    if (empty($ga['enabled'])) {
        respondError(403, 'GOOGLE_AUTH_DISABLED', 'ระบบปิดใช้งานการเข้าสู่ระบบผ่าน Google อยู่ขณะนี้');
    }
    $clientId = trim((string)($ga['client_id'] ?? ''));
    $verifySsl = (bool)($integrationConfig['scripture']['verify_ssl'] ?? true);
    $gUser = verifyGoogleIdToken($credential, $clientId, $verifySsl);

    // Whitelist check: email MUST exist in authorized staff users
    $matchedIdx = null;
    foreach ($store['users'] as $i => $u) {
        if (!empty($u['email']) && strcasecmp(trim((string)$u['email']), $gUser['email']) === 0) {
            $matchedIdx = $i;
            break;
        }
    }
    if ($matchedIdx === null) {
        addAudit($store, ['user' => $gUser['email'], 'role' => 'guest'], 'auth', 'google', 'GOOGLE_LOGIN_DENIED', "ปฏิเสธการเข้าสู่ระบบผ่าน Google (ไม่อยู่ในรายชื่อเจ้าหน้าที่): {$gUser['email']}");
        saveStore($storeFile, $store);
        respondError(403, 'STAFF_NOT_AUTHORIZED', "อีเมล {$gUser['email']} ยังไม่ได้รับสิทธิ์เจ้าหน้าที่ กรุณาติดต่อผู้ดูแลระบบ (Admin) เพื่อเพิ่มอีเมลของคุณ");
    }

    $u = &$store['users'][$matchedIdx];
    if (empty($u['is_active'])) {
        respondError(403, 'USER_DISABLED', 'บัญชีเจ้าหน้าที่นี้ถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ');
    }

    $u['google_sub'] = $gUser['sub'];
    if ($gUser['picture'] !== '') {
        $u['avatar_url'] = $gUser['picture'];
    }
    if (trim((string)($u['full_name'] ?? '')) === '' && $gUser['name'] !== '') {
        $u['full_name'] = $gUser['name'];
    }
    $u['last_login_at'] = date('c');

    $token = issueToken($u);
    $pub = publicUser($u);
    $dutiesStr = implode(', ', $pub['duties']);
    addAudit($store, ['user' => $u['username'], 'role' => $u['role']], 'auth', $u['id'], 'GOOGLE_LOGIN', "เข้าสู่ระบบด้วย Google: {$gUser['email']} ({$u['role']} — {$dutiesStr})");
    saveStore($storeFile, $store);

    respond(200, [
        'data' => [
            'access_token' => $token,
            'token_type' => 'Bearer',
            'user' => $pub
        ]
    ]);
}

// POST /auth/login (Emergency Local Admin / Fallback login)
if ($method === 'POST' && $route === '/auth/login') {
    $ga = $integrationConfig['google_auth'] ?? [];
    $hasGoogleClient = trim((string)($ga['client_id'] ?? '')) !== '';
    $allowFallback = (bool)($ga['allow_local_admin_fallback'] ?? true);
    if ($hasGoogleClient && !$allowFallback) {
        respondError(403, 'LOCAL_LOGIN_DISABLED', 'ระบบกำหนดให้เจ้าหน้าที่เข้าสู่ระบบผ่าน Google เท่านั้น');
    }

    $body = getRequestBody();
    $username = trim((string)($body['username'] ?? ''));
    $password = (string)($body['password'] ?? '');
    if ($username === '' || $password === '') {
        respondError(422, 'VALIDATION_ERROR', 'กรุณากรอกชื่อผู้ใช้และรหัสผ่าน');
    }
    foreach ($store['users'] as $u) {
        if (strcasecmp($u['username'], $username) === 0 || strcasecmp($u['email'] ?? '', $username) === 0) {
            if (empty($u['is_active'])) {
                respondError(403, 'USER_DISABLED', 'บัญชีผู้ใช้นี้ถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ');
            }
            if (empty($u['password_hash']) || !password_verify($password, (string)$u['password_hash'])) {
                respondError(401, 'INVALID_CREDENTIALS', 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง (หากเป็นบัญชี Google กรุณาเข้าสู่ระบบผ่านปุ่ม Google)');
            }
            $token = issueToken($u);
            $loginAuth = ['user' => $u['username'], 'role' => $u['role']];
            addAudit($store, $loginAuth, 'auth', $u['id'], 'LOGIN', "เข้าสู่ระบบ (Local): {$u['username']} ({$u['role']})");
            saveStore($storeFile, $store);
            respond(200, [
                'data' => [
                    'access_token' => $token,
                    'token_type' => 'Bearer',
                    'user' => publicUser($u)
                ]
            ]);
        }
    }
    respondError(401, 'INVALID_CREDENTIALS', 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
}

// GET /auth/me
if ($method === 'GET' && $route === '/auth/me') {
    if ($auth['role'] === 'guest') {
        respond(200, ['data' => ['id' => null, 'username' => 'guest', 'full_name' => 'บุคคลทั่วไป', 'role' => 'guest', 'level' => 0, 'duties' => []]]);
    }
    foreach ($store['users'] as $u) {
        if ((string)$u['id'] === (string)$auth['id']) {
            respond(200, ['data' => publicUser($u)]);
        }
    }
    respond(200, ['data' => ['id' => null, 'username' => 'guest', 'full_name' => 'บุคคลทั่วไป', 'role' => 'guest', 'level' => 0, 'duties' => []]]);
}

// POST /auth/logout
if ($method === 'POST' && $route === '/auth/logout') {
    if ($auth['role'] !== 'guest') {
        addAudit($store, $auth, 'auth', (string)$auth['id'], 'LOGOUT', "ออกจากระบบ: {$auth['user']}");
        saveStore($storeFile, $store);
    }
    respond(200, ['data' => ['logged_out' => true]]);
}

// GET /admin/users
if ($method === 'GET' && $route === '/admin/users') {
    requireRoles($auth, ['admin']);
    $list = array_map('publicUser', $store['users'] ?? []);
    respond(200, ['data' => $list]);
}

// POST /admin/users (Email-first Google Staff creation + duties: ผู้ปริวรรต, ผู้ตรวจทาน, ผู้แก้ไข, Admin)
if ($method === 'POST' && $route === '/admin/users') {
    requireRoles($auth, ['admin']);
    $body = getRequestBody();
    $email = strtolower(trim((string)($body['email'] ?? '')));
    $fullName = trim((string)($body['full_name'] ?? ''));
    $username = trim((string)($body['username'] ?? ''));
    $password = (string)($body['password'] ?? '');

    if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        respondError(422, 'VALIDATION_ERROR', 'กรุณาระบุอีเมล Google ของเจ้าหน้าที่ให้ถูกต้อง (เช่น staff@gmail.com)');
    }
    if ($fullName === '') {
        respondError(422, 'VALIDATION_ERROR', 'กรุณาระบุชื่อ–นามสกุลของเจ้าหน้าที่');
    }
    if ($username === '') {
        $prefix = preg_replace('/[^a-zA-Z0-9._-]/', '', explode('@', $email)[0] ?? 'staff');
        $username = $prefix !== '' ? $prefix : ('staff' . (count($store['users']) + 1));
    }

    $isAdmin = !empty($body['is_admin']) || strtolower(trim((string)($body['role'] ?? ''))) === 'admin';
    $rawDuties = is_array($body['duties'] ?? null) ? $body['duties'] : [];
    $role = $isAdmin
        ? 'admin'
        : (!empty($rawDuties)
            ? deriveRoleFromDuties(false, $rawDuties)
            : (in_array(strtolower(trim((string)($body['role'] ?? ''))), ['editor', 'reviewer', 'admin'], true)
                ? strtolower(trim((string)$body['role']))
                : 'editor'));
    $duties = normalizeDutiesInput($rawDuties, $role);

    foreach ($store['users'] as $u) {
        if (!empty($u['email']) && strcasecmp(trim((string)$u['email']), $email) === 0) {
            respondError(409, 'DUPLICATE_EMAIL', 'อีเมล Google นี้มีอยู่ในรายชื่อเจ้าหน้าที่แล้ว');
        }
        if (strcasecmp($u['username'], $username) === 0) {
            $username .= '-' . (count($store['users']) + 1);
        }
    }

    $uid = 'u-' . ($store['next_user_id'] ?? (count($store['users']) + 1));
    $store['next_user_id'] = (int)($store['next_user_id'] ?? (count($store['users']) + 1)) + 1;
    $newUser = [
        'id' => $uid,
        'username' => $username,
        'full_name' => $fullName,
        'email' => $email,
        'role' => $role,
        'level' => ROLE_LEVEL_MAP[$role],
        'duties' => $duties,
        'is_active' => true,
        'password_hash' => strlen($password) >= 4 ? password_hash($password, PASSWORD_DEFAULT) : null,
        'created_at' => date('c')
    ];
    $store['users'][] = $newUser;
    addAudit($store, $auth, 'user', $uid, 'CREATE_USER', "เพิ่มเจ้าหน้าที่ Google: {$email} ({$role} — " . implode(', ', $duties) . ")");
    saveStore($storeFile, $store);
    respond(201, ['data' => publicUser($newUser)]);
}

// PATCH /admin/users/{userId}
if ($method === 'PATCH' && preg_match('#^/admin/users/([^/]+)$#', $route, $um)) {
    requireRoles($auth, ['admin']);
    $targetId = $um[1];
    $body = getRequestBody();
    foreach ($store['users'] as &$u) {
        if ((string)$u['id'] === (string)$targetId) {
            $hasRoleOrDuties = array_key_exists('role', $body) || array_key_exists('is_admin', $body) || array_key_exists('duties', $body);
            if ($hasRoleOrDuties) {
                $nextIsAdmin = array_key_exists('is_admin', $body)
                    ? (bool)$body['is_admin']
                    : (array_key_exists('role', $body) ? strtolower(trim((string)$body['role'])) === 'admin' : ($u['role'] === 'admin'));
                $nextRawDuties = array_key_exists('duties', $body) && is_array($body['duties'])
                    ? $body['duties']
                    : ($u['duties'] ?? []);

                if ((string)$u['id'] === (string)$auth['id'] && !$nextIsAdmin) {
                    respondError(422, 'CANNOT_DEMOTE_SELF', 'ไม่สามารถถอดสิทธิ์ Admin ของบัญชีที่กำลังใช้งานอยู่ได้');
                }

                $nextRole = $nextIsAdmin
                    ? 'admin'
                    : (!empty($nextRawDuties)
                        ? deriveRoleFromDuties(false, $nextRawDuties)
                        : (in_array(strtolower(trim((string)($body['role'] ?? ''))), ['editor', 'reviewer'], true)
                            ? strtolower(trim((string)$body['role']))
                            : 'editor'));
                $u['role'] = $nextRole;
                $u['level'] = ROLE_LEVEL_MAP[$nextRole];
                $u['duties'] = normalizeDutiesInput($nextRawDuties, $nextRole);
            }
            if (array_key_exists('full_name', $body) && trim((string)$body['full_name']) !== '') {
                $u['full_name'] = trim((string)$body['full_name']);
            }
            if (array_key_exists('email', $body)) {
                $newEmail = strtolower(trim((string)$body['email']));
                if ($newEmail !== '' && !filter_var($newEmail, FILTER_VALIDATE_EMAIL)) {
                    respondError(422, 'INVALID_EMAIL', 'รูปแบบอีเมลไม่ถูกต้อง');
                }
                foreach ($store['users'] as $other) {
                    if ((string)$other['id'] !== (string)$targetId && !empty($other['email']) && strcasecmp((string)$other['email'], $newEmail) === 0) {
                        respondError(409, 'DUPLICATE_EMAIL', 'อีเมลนี้ถูกใช้โดยเจ้าหน้าที่คนอื่นแล้ว');
                    }
                }
                $u['email'] = $newEmail;
            }
            if (array_key_exists('is_active', $body)) {
                if ((string)$u['id'] === (string)$auth['id'] && !$body['is_active']) {
                    respondError(422, 'CANNOT_DISABLE_SELF', 'ไม่สามารถระงับบัญชีผู้ดูแลระบบที่กำลังใช้งานอยู่ได้');
                }
                $u['is_active'] = (bool)$body['is_active'];
            }
            if (!empty($body['password'])) {
                if (strlen((string)$body['password']) < 4) {
                    respondError(422, 'WEAK_PASSWORD', 'รหัสผ่านใหม่ต้องมีอย่างน้อย 4 ตัวอักษร');
                }
                $u['password_hash'] = password_hash((string)$body['password'], PASSWORD_DEFAULT);
            }
            $pub = publicUser($u);
            addAudit($store, $auth, 'user', $targetId, 'UPDATE_USER', "อัปเดตเจ้าหน้าที่: {$pub['email']} ({$pub['role']} — " . implode(', ', $pub['duties']) . ")");
            saveStore($storeFile, $store);
            respond(200, ['data' => $pub]);
        }
    }
    unset($u);
    respondError(404, 'USER_NOT_FOUND', 'ไม่พบบัญชีเจ้าหน้าที่ที่ระบุ');
}

// DELETE /admin/users/{userId}
if ($method === 'DELETE' && preg_match('#^/admin/users/([^/]+)$#', $route, $um)) {
    requireRoles($auth, ['admin']);
    $targetId = $um[1];
    if ((string)$targetId === (string)$auth['id']) {
        respondError(422, 'CANNOT_DELETE_SELF', 'ไม่สามารถลบบัญชีผู้ดูแลระบบที่กำลังใช้งานอยู่ได้');
    }
    foreach ($store['users'] as $i => $u) {
        if ((string)$u['id'] === (string)$targetId) {
            $removedEmail = $u['email'] ?: $u['username'];
            array_splice($store['users'], $i, 1);
            addAudit($store, $auth, 'user', $targetId, 'DELETE_USER', "ลบสิทธิ์เจ้าหน้าที่: {$removedEmail}");
            saveStore($storeFile, $store);
            respond(204);
        }
    }
    respondError(404, 'USER_NOT_FOUND', 'ไม่พบบัญชีเจ้าหน้าที่ที่ระบุ');
}

// Reset demo endpoint (Admin only + auto backup before reset)
if ($method === 'POST' && $route === '/demo/reset') {
    requireRoles($auth, ['admin']);
    if (file_exists($storeFile)) {
        $backupDir = $dataDir . DIRECTORY_SEPARATOR . 'backups';
        if (!is_dir($backupDir)) {
            mkdir($backupDir, 0777, true);
        }
        copy($storeFile, $backupDir . DIRECTORY_SEPARATOR . 'store-before-reset-' . date('Ymd-His') . '.json');
        unlink($storeFile);
    }
    $store = loadStore($storeFile, $seedFile);
    respond(200, ['data' => ['reset' => true, 'documents_count' => count($store['documents'])]]);
}

// GET /metadata/options
if ($method === 'GET' && $route === '/metadata/options') {
    respond(200, ['data' => $store['metadata_options']]);
}

// GET /media/folders — scan folders under ms/
if ($method === 'GET' && $route === '/media/folders') {
    respond(200, ['data' => scanMediaFolders($rootDir)]);
}

// POST /media/upload — upload one or more manuscript images into ms/<folder>/ (and optional auto-sync to document)
if ($method === 'POST' && $route === '/media/upload') {
    requireRoles($auth, ['editor', 'reviewer', 'admin']);

    $rawFolder = trim((string)($_POST['folder_name'] ?? ''));
    $rawFolder = preg_replace('#^ms[\\/]+#i', '', $rawFolder);
    $safeFolder = preg_replace('/[^A-Za-z0-9_\-]/', '-', $rawFolder);
    $safeFolder = trim((string)preg_replace('/-+/', '-', (string)$safeFolder), '-.');
    if ($safeFolder === '') {
        $safeFolder = 'doc-' . date('Ymd-His');
    }

    $msRoot = $rootDir . DIRECTORY_SEPARATOR . 'ms';
    if (!is_dir($msRoot)) {
        mkdir($msRoot, 0777, true);
    }
    $targetDir = $msRoot . DIRECTORY_SEPARATOR . $safeFolder;
    if (!is_dir($targetDir)) {
        mkdir($targetDir, 0777, true);
    }

    // Normalize single or multi-file $_FILES input
    $fileQueue = [];
    $fieldKey = isset($_FILES['files']) ? 'files' : (isset($_FILES['file']) ? 'file' : null);
    if ($fieldKey !== null) {
        $f = $_FILES[$fieldKey];
        if (is_array($f['name'])) {
            $count = count($f['name']);
            for ($i = 0; $i < $count; $i++) {
                $fileQueue[] = [
                    'name' => (string)$f['name'][$i],
                    'tmp_name' => (string)$f['tmp_name'][$i],
                    'error' => (int)$f['error'][$i],
                    'size' => (int)$f['size'][$i]
                ];
            }
        } else {
            $fileQueue[] = [
                'name' => (string)$f['name'],
                'tmp_name' => (string)$f['tmp_name'],
                'error' => (int)$f['error'],
                'size' => (int)$f['size']
            ];
        }
    }

    if (empty($fileQueue)) {
        respondError(422, 'NO_FILES', 'กรุณาเลือกไฟล์ภาพอย่างน้อย 1 ไฟล์เพื่ออัปโหลด (หากไฟล์ใหญ่เกินกำหนดอาจถูกจำกัดโดย upload_max_filesize ของ PHP)');
    }

    $allowedExt = ['jpg', 'jpeg', 'png', 'webp', 'gif'];
    $maxBytes = 25 * 1024 * 1024; // 25 MB per file
    $relFolder = 'ms/' . $safeFolder;
    $uploaded = [];
    $skipped = [];

    foreach ($fileQueue as $item) {
        $origName = $item['name'];
        if ($item['error'] !== UPLOAD_ERR_OK) {
            $errText = match ($item['error']) {
                UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE => 'ไฟล์มีขนาดใหญ่เกินค่าที่เซิร์ฟเวอร์อนุญาต',
                UPLOAD_ERR_PARTIAL => 'อัปโหลดไฟล์ไม่สมบูรณ์',
                UPLOAD_ERR_NO_FILE => 'ไม่พบไฟล์ที่เลือก',
                default => 'เกิดข้อผิดพลาดในการอัปโหลด (code ' . $item['error'] . ')'
            };
            $skipped[] = ['file' => $origName, 'reason' => $errText];
            continue;
        }
        if ($item['size'] > $maxBytes) {
            $skipped[] = ['file' => $origName, 'reason' => 'ไฟล์ใหญ่เกิน 25 MB'];
            continue;
        }
        $ext = strtolower(pathinfo($origName, PATHINFO_EXTENSION));
        if (!in_array($ext, $allowedExt, true)) {
            $skipped[] = ['file' => $origName, 'reason' => 'รองรับเฉพาะไฟล์ภาพ .jpg, .jpeg, .png, .webp, .gif'];
            continue;
        }
        $imgInfo = @getimagesize($item['tmp_name']);
        if ($imgInfo === false) {
            $skipped[] = ['file' => $origName, 'reason' => 'ไฟล์ไม่ใช่รูปภาพที่ถูกต้อง'];
            continue;
        }

        $baseName = pathinfo($origName, PATHINFO_FILENAME);
        $safeBase = preg_replace('/[^A-Za-z0-9_\-]/', '-', $baseName);
        $safeBase = trim((string)preg_replace('/-+/', '-', (string)$safeBase), '-.');
        if ($safeBase === '') {
            $safeBase = 'page-' . (count($uploaded) + 1);
        }

        $finalName = $safeBase . '.' . $ext;
        $counter = 2;
        while (file_exists($targetDir . DIRECTORY_SEPARATOR . $finalName)) {
            $finalName = $safeBase . '-' . $counter . '.' . $ext;
            $counter++;
        }

        $destPath = $targetDir . DIRECTORY_SEPARATOR . $finalName;
        $moved = is_uploaded_file($item['tmp_name'])
            ? move_uploaded_file($item['tmp_name'], $destPath)
            : rename($item['tmp_name'], $destPath);

        if (!$moved) {
            $skipped[] = ['file' => $origName, 'reason' => 'ไม่สามารถบันทึกไฟล์ลงโฟลเดอร์ ms/ ได้'];
            continue;
        }

        $uploaded[] = $relFolder . '/' . $finalName;
    }

    if (empty($uploaded)) {
        $firstReason = $skipped[0]['reason'] ?? 'ไม่สามารถอัปโหลดไฟล์ภาพได้';
        respondError(422, 'UPLOAD_FAILED', $firstReason, $skipped);
    }

    usort($uploaded, fn($a, $b) => strnatcasecmp($a, $b));

    // Optional: immediately bind & create transcription pages for an existing document
    $docId = trim((string)($_POST['document_id'] ?? ''));
    $autoSync = in_array(strtolower(trim((string)($_POST['auto_sync'] ?? '0'))), ['1', 'true', 'yes'], true);
    $createdPages = [];

    if ($docId !== '' && $autoSync) {
        if ($isScriptureMode) {
            try {
                $scriptureClient = new ScriptureApiClient($integrationConfig['scripture'], $overlayFile);
                $doc = $scriptureClient->getDocument($docId, false);
                $maxOrder = 0.0;
                foreach ($doc['pages'] ?? [] as $p) {
                    if ((float)($p['page_order'] ?? 0) > $maxOrder) {
                        $maxOrder = (float)$p['page_order'];
                    }
                }
                foreach ($uploaded as $filePath) {
                    $maxOrder++;
                    $createdPages[] = $scriptureClient->createPage($docId, [
                        'original_page_label' => pathinfo($filePath, PATHINFO_FILENAME),
                        'page_order' => $maxOrder,
                        'image_url' => $filePath,
                        'normalized_text' => '',
                        'status' => 'not_started'
                    ], $auth);
                }
            } catch (ScriptureApiException $e) {
                respondError($e->httpStatus, $e->errorCode, $e->getMessage(), $e->details);
            }
        } else {
            foreach ($store['documents'] as &$d) {
                if ((string)$d['id'] === $docId && empty($d['deleted_at'])) {
                    if (empty($d['image_folder'])) {
                        $d['image_folder'] = $relFolder;
                    }
                    $maxOrder = 0;
                    foreach ($d['pages'] ?? [] as $p) {
                        if (!empty($p['deleted_at'])) continue;
                        if ((int)($p['page_order'] ?? 0) > $maxOrder) {
                            $maxOrder = (int)$p['page_order'];
                        }
                    }
                    $now = date('c');
                    foreach ($uploaded as $filePath) {
                        $maxOrder++;
                        $pageId = (string)($store['next_page_id'] ?? 5010);
                        $store['next_page_id'] = (int)$pageId + 1;
                        $page = [
                            'id' => $pageId,
                            'document_id' => $d['id'],
                            'page_order' => $maxOrder,
                            'original_page_label' => pathinfo($filePath, PATHINFO_FILENAME),
                            'diplomatic_text' => null,
                            'normalized_text' => '',
                            'translation_notes' => null,
                            'font_family_hint' => 'pali-thai-serif',
                            'image_url' => $filePath,
                            'line_guides' => [],
                            'status' => 'not_started',
                            'review_comment' => null,
                            'transcribed_by' => $auth['user'],
                            'reviewed_by' => null,
                            'reviewed_at' => null,
                            'created_at' => $now,
                            'updated_at' => $now,
                            'deleted_at' => null
                        ];
                        $d['pages'][] = $page;
                        $createdPages[] = $page;
                    }
                    $activeCount = count(array_filter($d['pages'] ?? [], fn($p) => empty($p['deleted_at'])));
                    if (empty($d['page_count']) || $d['page_count'] < $activeCount) {
                        $d['page_count'] = $activeCount;
                    }
                    $d['updated_by'] = $auth['user'];
                    $d['updated_at'] = $now;
                    break;
                }
            }
            unset($d);
        }
    }

    addAudit(
        $store,
        $auth,
        'media',
        $relFolder,
        'UPLOAD_MEDIA',
        "อัปโหลดภาพใหม่ " . count($uploaded) . " ไฟล์ลง {$relFolder}" . (!empty($createdPages) ? " และสร้างหน้าปริวรรต " . count($createdPages) . " หน้า" : "")
    );
    saveStore($storeFile, $store);

    respond(201, [
        'data' => [
            'folder' => $relFolder,
            'folder_name' => $safeFolder,
            'uploaded_count' => count($uploaded),
            'uploaded_files' => $uploaded,
            'skipped' => $skipped,
            'synced_pages_count' => count($createdPages),
            'created_pages' => $createdPages
        ]
    ]);
}

// GET /admin/audit-logs
if ($method === 'GET' && $route === '/admin/audit-logs') {
    requireRoles($auth, ['editor', 'reviewer', 'admin']);
    $logs = $store['audit_logs'];
    if ($auth['role'] === 'editor') {
        $logs = array_values(array_filter($logs, fn($l) => $l['actor'] === $auth['user']));
    }
    respond(200, ['data' => $logs]);
}

// GET /integration/status (public summary of active data source)
if ($method === 'GET' && $route === '/integration/status') {
    respond(200, ['data' => publicIntegrationConfig($integrationConfig, false)]);
}

// GET /admin/integration (Admin only)
if ($method === 'GET' && $route === '/admin/integration') {
    requireRoles($auth, ['admin']);
    respond(200, ['data' => publicIntegrationConfig($integrationConfig, true)]);
}

// PUT /admin/integration (Admin only — update data source & Scripture API settings)
if (($method === 'PUT' || $method === 'PATCH') && $route === '/admin/integration') {
    requireRoles($auth, ['admin']);
    $body = getRequestBody();
    $next = $integrationConfig;

    if (isset($body['data_source']) && in_array($body['data_source'], ['local', 'scripture_api'], true)) {
        $next['data_source'] = $body['data_source'];
    }
    if (isset($body['scripture']) && is_array($body['scripture'])) {
        $in = $body['scripture'];
        if (array_key_exists('base_url', $in)) {
            $url = rtrim(trim((string)$in['base_url']), '/');
            if ($url !== '' && !preg_match('#^https?://#i', $url)) {
                respondError(422, 'INVALID_URL', 'Base URL ต้องขึ้นต้นด้วย http:// หรือ https://');
            }
            $next['scripture']['base_url'] = $url ?: 'https://scripture.dhammakaya.network';
        }
        if (array_key_exists('auth_type', $in)) {
            $at = (string)$in['auth_type'];
            if (in_array($at, ['none', 'apikey_header', 'bearer', 'apikey_query', 'basic', 'cookie'], true)) {
                $next['scripture']['auth_type'] = $at;
            }
        }
        if (array_key_exists('auth_header', $in)) {
            $next['scripture']['auth_header'] = trim((string)$in['auth_header']) ?: 'ApiKey';
        }
        // Only overwrite api_key / password if explicitly provided (or clear flag set)
        if (!empty($in['clear_api_key'])) {
            $next['scripture']['api_key'] = '';
        } elseif (array_key_exists('api_key', $in) && trim((string)$in['api_key']) !== '') {
            $next['scripture']['api_key'] = trim((string)$in['api_key']);
        }
        if (array_key_exists('username', $in)) {
            $next['scripture']['username'] = trim((string)$in['username']);
        }
        if (!empty($in['clear_password'])) {
            $next['scripture']['password'] = '';
        } elseif (array_key_exists('password', $in) && (string)$in['password'] !== '') {
            $next['scripture']['password'] = (string)$in['password'];
        }
        if (array_key_exists('timeout_seconds', $in)) {
            $next['scripture']['timeout_seconds'] = max(3, min(60, (int)$in['timeout_seconds']));
        }
        if (array_key_exists('verify_ssl', $in)) {
            $next['scripture']['verify_ssl'] = (bool)$in['verify_ssl'];
        }
        if (array_key_exists('default_page_size', $in)) {
            $next['scripture']['default_page_size'] = max(5, min(200, (int)$in['default_page_size']));
        }
        if (array_key_exists('order_by', $in)) {
            $next['scripture']['order_by'] = trim((string)$in['order_by']) ?: 'IdDesc';
        }
    }

    saveIntegrationConfig($configFile, $next);
    addAudit(
        $store,
        $auth,
        'integration',
        'config',
        'UPDATE_INTEGRATION',
        "เปลี่ยนแหล่งข้อมูลเป็น: {$next['data_source']} ({$next['scripture']['base_url']}, auth={$next['scripture']['auth_type']})"
    );
    saveStore($storeFile, $store);
    respond(200, ['data' => publicIntegrationConfig($next, true)]);
}

// POST /admin/integration/test (Admin only — test live Scripture API connectivity)
if ($method === 'POST' && $route === '/admin/integration/test') {
    requireRoles($auth, ['admin']);
    $body = getRequestBody();
    $testCfg = $integrationConfig['scripture'];
    if (isset($body['scripture']) && is_array($body['scripture'])) {
        $in = $body['scripture'];
        if (!empty($in['base_url'])) $testCfg['base_url'] = rtrim(trim((string)$in['base_url']), '/');
        if (!empty($in['auth_type'])) $testCfg['auth_type'] = (string)$in['auth_type'];
        if (array_key_exists('auth_header', $in) && trim((string)$in['auth_header']) !== '') {
            $testCfg['auth_header'] = trim((string)$in['auth_header']);
        }
        if (array_key_exists('api_key', $in) && trim((string)$in['api_key']) !== '') {
            $testCfg['api_key'] = trim((string)$in['api_key']);
        }
        if (array_key_exists('username', $in)) $testCfg['username'] = trim((string)$in['username']);
        if (array_key_exists('password', $in) && (string)$in['password'] !== '') $testCfg['password'] = (string)$in['password'];
        if (array_key_exists('verify_ssl', $in)) $testCfg['verify_ssl'] = (bool)$in['verify_ssl'];
        if (array_key_exists('timeout_seconds', $in)) $testCfg['timeout_seconds'] = max(3, min(60, (int)$in['timeout_seconds']));
        if (array_key_exists('order_by', $in) && trim((string)$in['order_by']) !== '') $testCfg['order_by'] = trim((string)$in['order_by']);
    }
    $client = new ScriptureApiClient($testCfg, $overlayFile);
    $res = $client->testConnection();
    respond(200, ['data' => $res]);
}

// ============================================================================
// SCRIPTURE API LIVE MODE ROUTER
// When data_source === 'scripture_api', proxy & map all document/page/search
// routes directly to Scripture API (Resources, Manuscript, Pages, Contents).
// ============================================================================
if ($isScriptureMode) {
    $scriptureClient = new ScriptureApiClient($integrationConfig['scripture'], $overlayFile);
    $isGuest = ($auth['role'] === 'guest');

    try {
        // GET /search
        if ($method === 'GET' && $route === '/search') {
            $q = trim((string)($_GET['q'] ?? ''));
            $scope = $_GET['scope'] ?? 'all';
            $results = $scriptureClient->searchDocuments($q, $scope, $isGuest);
            respond(200, [
                'data' => $results,
                'meta' => [
                    'source' => 'scripture_api',
                    'query' => $q,
                    'scope' => $scope,
                    'total_items' => count($results)
                ]
            ]);
        }

        // GET /documents
        if ($method === 'GET' && $route === '/documents') {
            $result = $scriptureClient->listDocuments([
                'search' => $_GET['search'] ?? '',
                'type' => $_GET['type'] ?? '',
                'script' => $_GET['script'] ?? '',
                'language' => $_GET['language'] ?? '',
                'status' => $_GET['status'] ?? '',
                'page' => $_GET['page'] ?? 1,
                'limit' => $_GET['limit'] ?? ($integrationConfig['scripture']['default_page_size'] ?? 30)
            ], $isGuest);
            respond(200, $result);
        }

        // POST /documents -> POST api/Resources (+ optional POST api/Resources/Manuscript/{id})
        if ($method === 'POST' && $route === '/documents') {
            requireRoles($auth, ['editor', 'reviewer', 'admin']);
            $body = getRequestBody();
            $errors = [];
            foreach (['document_code' => 'รหัสเอกสาร', 'title' => 'ชื่อเรื่องหลัก'] as $field => $label) {
                if (trim((string)($body[$field] ?? '')) === '') {
                    $errors[] = ['field' => $field, 'message' => "กรุณาระบุ{$label}"];
                }
            }
            if (!empty($errors)) {
                respondError(422, 'VALIDATION_ERROR', 'ข้อมูล InfoCard ไม่ครบถ้วน', $errors);
            }
            $doc = $scriptureClient->createDocument($body, $auth);
            addAudit($store, $auth, 'document', (string)$doc['id'], 'CREATE_INFOCARD', "[Scripture API] สร้าง Resource #{$doc['id']}: {$doc['document_code']} ({$doc['title']})");
            saveStore($storeFile, $store);
            respond(201, ['data' => $doc]);
        }

        // Match /documents/{id} and nested routes
        if (preg_match('#^/documents/([^/]+)(?:/(status|pages(?:/(?:reorder|sync-images))?))?$#', $route, $m)) {
            $docId = $m[1];
            $sub = $m[2] ?? '';

            if ($method === 'GET' && $sub === '') {
                $focusPageId = isset($_GET['focus_page_id']) && $_GET['focus_page_id'] !== '' ? (string)$_GET['focus_page_id'] : null;
                $doc = $scriptureClient->getDocument($docId, $isGuest, $focusPageId);
                respond(200, ['data' => $doc]);
            }

            if (($method === 'PUT' || $method === 'PATCH') && $sub === '') {
                requireRoles($auth, ['editor', 'reviewer', 'admin']);
                $body = getRequestBody();
                $doc = $scriptureClient->updateDocument($docId, $body, $auth);
                addAudit($store, $auth, 'document', $docId, 'UPDATE_INFOCARD', "[Scripture API] แก้ไข Resource #{$docId}: {$doc['document_code']}");
                saveStore($storeFile, $store);
                respond(200, ['data' => $doc]);
            }

            if ($method === 'PATCH' && $sub === 'status') {
                requireRoles($auth, ['reviewer', 'admin']);
                $body = getRequestBody();
                $newStatus = $body['status'] ?? '';
                if (!in_array($newStatus, ['draft', 'published', 'archived'], true)) {
                    respondError(422, 'INVALID_STATUS', 'สถานะเอกสารไม่ถูกต้อง');
                }
                $doc = $scriptureClient->changeDocumentStatus($docId, $newStatus);
                addAudit($store, $auth, 'document', $docId, 'CHANGE_DOC_STATUS', "[Scripture API] เปลี่ยนสถานะ Resource #{$docId} → {$newStatus}");
                saveStore($storeFile, $store);
                respond(200, ['data' => $doc]);
            }

            if ($method === 'DELETE' && $sub === '') {
                requireRoles($auth, ['reviewer', 'admin']);
                $scriptureClient->deleteDocument($docId);
                addAudit($store, $auth, 'document', $docId, 'DELETE_INFOCARD', "[Scripture API] ลบ Resource #{$docId}");
                saveStore($storeFile, $store);
                respond(204);
            }

            if ($method === 'POST' && $sub === 'pages') {
                requireRoles($auth, ['editor', 'reviewer', 'admin']);
                $body = getRequestBody();
                $label = trim((string)($body['original_page_label'] ?? ''));
                if ($label === '') {
                    respondError(422, 'VALIDATION_ERROR', 'กรุณาระบุเลขหน้าต้นฉบับ');
                }
                $page = $scriptureClient->createPage($docId, $body, $auth);
                addAudit($store, $auth, 'page', (string)$page['id'], 'CREATE_PAGE', "[Scripture API] เพิ่มหน้า '{$label}' ใน Resource #{$docId}");
                saveStore($storeFile, $store);
                respond(201, ['data' => $page]);
            }

            if ($method === 'POST' && $sub === 'pages/sync-images') {
                requireRoles($auth, ['editor', 'reviewer', 'admin']);
                $body = getRequestBody();
                $folder = normalizeSafeMediaPath($body['image_folder'] ?? null, false);
                if ($folder === null) {
                    respondError(422, 'NO_IMAGE_FOLDER', 'กรุณาระบุโฟลเดอร์ภาพใต้ ms/ (เช่น ms/JK)');
                }
                $files = listImagesInFolder($rootDir, $folder);
                if (empty($files)) {
                    respondError(404, 'NO_IMAGES_FOUND', "ไม่พบไฟล์ภาพในโฟลเดอร์ {$folder}");
                }
                $doc = $scriptureClient->getDocument($docId, false);
                $existingUrls = [];
                $maxOrder = 0;
                foreach ($doc['pages'] ?? [] as $p) {
                    if (!empty($p['image_url_raw'])) $existingUrls[strtolower($p['image_url_raw'])] = true;
                    if (!empty($p['image_url'])) $existingUrls[strtolower($p['image_url'])] = true;
                    if ((float)($p['page_order'] ?? 0) > $maxOrder) $maxOrder = (float)$p['page_order'];
                }
                $created = [];
                $skipped = 0;
                foreach ($files as $filePath) {
                    if (isset($existingUrls[strtolower($filePath)])) {
                        $skipped++;
                        continue;
                    }
                    $maxOrder++;
                    $created[] = $scriptureClient->createPage($docId, [
                        'original_page_label' => pathinfo($filePath, PATHINFO_FILENAME),
                        'page_order' => $maxOrder,
                        'image_url' => $filePath,
                        'normalized_text' => '',
                        'status' => 'not_started'
                    ], $auth);
                }
                addAudit($store, $auth, 'document', $docId, 'SYNC_IMAGES', "[Scripture API] ซิงก์ภาพจาก {$folder} เข้า Resource #{$docId}: เพิ่ม " . count($created) . " หน้า");
                saveStore($storeFile, $store);
                respond(200, [
                    'data' => [
                        'image_folder' => $folder,
                        'total_images_found' => count($files),
                        'created_count' => count($created),
                        'skipped_count' => $skipped,
                        'created_pages' => $created
                    ]
                ]);
            }

            if ($method === 'PUT' && $sub === 'pages/reorder') {
                requireRoles($auth, ['editor', 'reviewer', 'admin']);
                $body = getRequestBody();
                $orderedIds = $body['page_ids'] ?? [];
                if (!is_array($orderedIds)) {
                    respondError(422, 'VALIDATION_ERROR', 'กรุณาส่งรายการ page_ids');
                }
                $scriptureClient->reorderPages($docId, $orderedIds);
                addAudit($store, $auth, 'document', $docId, 'REORDER_PAGES', "[Scripture API] จัดเรียงลำดับหน้าใน Resource #{$docId}");
                saveStore($storeFile, $store);
                respond(200, ['data' => ['reordered' => true]]);
            }
        }

        // Match /pages/{pageId} and nested routes
        if (preg_match('#^/pages/([^/]+)(?:/(status|revisions))?$#', $route, $m)) {
            $pageId = $m[1];
            $sub = $m[2] ?? '';

            if ($method === 'GET' && $sub === '') {
                $page = $scriptureClient->getPage($pageId, $isGuest);
                respond(200, ['data' => $page]);
            }

            if ($method === 'GET' && $sub === 'revisions') {
                requireRoles($auth, ['editor', 'reviewer', 'admin']);
                $revs = $scriptureClient->getPageRevisions($pageId);
                if (empty($revs)) {
                    $page = $scriptureClient->getPage($pageId, false);
                    $revs = [[
                        'version' => 1,
                        'diplomatic_text' => $page['diplomatic_text'],
                        'normalized_text' => $page['normalized_text'],
                        'changed_by' => $page['transcribed_by'] ?? 'Scripture API',
                        'changed_at' => $page['updated_at'] ?? date('c')
                    ]];
                }
                respond(200, ['data' => $revs]);
            }

            if (($method === 'PUT' || $method === 'PATCH') && $sub === '') {
                requireRoles($auth, ['editor', 'reviewer', 'admin']);
                $body = getRequestBody();
                $page = $scriptureClient->updatePage($pageId, $body, $auth);
                addAudit($store, $auth, 'page', $pageId, 'UPDATE_PAGE', "[Scripture API] แก้ไขหน้า #{$pageId} ('{$page['original_page_label']}')");
                saveStore($storeFile, $store);
                respond(200, ['data' => $page]);
            }

            if ($method === 'PATCH' && $sub === 'status') {
                requireRoles($auth, ['editor', 'reviewer', 'admin']);
                $body = getRequestBody();
                $newStatus = $body['status'] ?? '';
                $comment = trim((string)($body['review_comment'] ?? ''));
                if ($auth['role'] === 'editor' && !in_array($newStatus, ['in_progress', 'pending_review'], true)) {
                    respondError(403, 'FORBIDDEN', 'Editor สามารถส่งตรวจทานได้เท่านั้น');
                }
                if ($newStatus === 'needs_revision' && $comment === '') {
                    respondError(422, 'COMMENT_REQUIRED', 'กรุณาระบุความเห็นผู้ตรวจทานเมื่อส่งกลับแก้ไข');
                }
                $page = $scriptureClient->changePageStatus($pageId, $newStatus, $comment, $auth);
                addAudit($store, $auth, 'page', $pageId, 'CHANGE_PAGE_STATUS', "[Scripture API] เปลี่ยนสถานะหน้า #{$pageId} → {$newStatus}");
                saveStore($storeFile, $store);
                respond(200, ['data' => $page]);
            }

            if ($method === 'DELETE' && $sub === '') {
                requireRoles($auth, ['editor', 'reviewer', 'admin']);
                $scriptureClient->deletePage($pageId);
                addAudit($store, $auth, 'page', $pageId, 'DELETE_PAGE', "[Scripture API] ลบหน้า #{$pageId}");
                saveStore($storeFile, $store);
                respond(204);
            }
        }
    } catch (ScriptureApiException $e) {
        respondError($e->httpStatus, $e->errorCode, $e->getMessage(), $e->details);
    }
}

// GET /search
if ($method === 'GET' && $route === '/search') {
    $q = trim((string)($_GET['q'] ?? ''));
    $scope = $_GET['scope'] ?? 'all'; // all | metadata | transcription
    $results = [];

    if ($q !== '') {
        foreach ($store['documents'] as $doc) {
            if (!empty($doc['deleted_at'])) continue;
            if ($auth['role'] === 'guest' && ($doc['status'] ?? '') !== 'published') continue;

            if ($scope === 'all' || $scope === 'metadata') {
                $keywordsStr = implode(' ', $doc['keywords'] ?? []);
                $matchedMeta = containsText($doc['title'] ?? '', $q)
                    || containsText($doc['subtitle'] ?? '', $q)
                    || containsText($doc['document_code'] ?? '', $q)
                    || containsText($doc['abstract'] ?? '', $q)
                    || containsText($keywordsStr, $q);

                if ($matchedMeta) {
                    $results[] = [
                        'match_type' => 'metadata',
                        'document_id' => $doc['id'],
                        'document_code' => $doc['document_code'],
                        'document_title' => $doc['title'],
                        'document_status' => $doc['status'],
                        'page_id' => null,
                        'original_page_label' => null,
                        'snippet' => buildSnippet(($doc['abstract'] ?: $doc['title']), $q)
                    ];
                }
            }

            if ($scope === 'all' || $scope === 'transcription') {
                foreach (($doc['pages'] ?? []) as $page) {
                    if (!empty($page['deleted_at'])) continue;
                    if ($auth['role'] === 'guest' && ($page['status'] ?? '') !== 'approved') continue;

                    $sourceText = null;
                    if (containsText($page['normalized_text'] ?? '', $q)) {
                        $sourceText = $page['normalized_text'];
                    } elseif (containsText($page['diplomatic_text'] ?? '', $q)) {
                        $sourceText = $page['diplomatic_text'];
                    } elseif (containsText($page['translation_notes'] ?? '', $q)) {
                        $sourceText = $page['translation_notes'];
                    }

                    if ($sourceText !== null) {
                        $results[] = [
                            'match_type' => 'transcription',
                            'document_id' => $doc['id'],
                            'document_code' => $doc['document_code'],
                            'document_title' => $doc['title'],
                            'document_status' => $doc['status'],
                            'page_id' => $page['id'],
                            'page_order' => $page['page_order'],
                            'original_page_label' => $page['original_page_label'],
                            'page_status' => $page['status'],
                            'snippet' => buildSnippet($sourceText, $q)
                        ];
                    }
                }
            }
        }
    }

    respond(200, [
        'data' => $results,
        'meta' => [
            'query' => $q,
            'scope' => $scope,
            'total_items' => count($results)
        ]
    ]);
}

// GET /documents
if ($method === 'GET' && $route === '/documents') {
    $search = trim((string)($_GET['search'] ?? ''));
    $type = trim((string)($_GET['type'] ?? ''));
    $script = trim((string)($_GET['script'] ?? ''));
    $language = trim((string)($_GET['language'] ?? ''));
    $statusFilter = trim((string)($_GET['status'] ?? ''));
    $includeDeleted = ($_GET['include_deleted'] ?? '') === 'true' && $auth['role'] === 'admin';

    $filtered = [];
    foreach ($store['documents'] as $doc) {
        $isDeleted = !empty($doc['deleted_at']);
        if ($isDeleted && !$includeDeleted) continue;
        if ($auth['role'] === 'guest' && ($doc['status'] ?? '') !== 'published') continue;
        if ($type !== '' && ($doc['document_type'] ?? '') !== $type) continue;
        if ($script !== '' && ($doc['script_type'] ?? '') !== $script) continue;
        if ($language !== '' && ($doc['language'] ?? '') !== $language) continue;
        if ($statusFilter !== '' && $auth['role'] !== 'guest' && ($doc['status'] ?? '') !== $statusFilter) continue;

        if ($search !== '') {
            $kw = implode(' ', $doc['keywords'] ?? []);
            $hit = containsText($doc['title'] ?? '', $search)
                || containsText($doc['subtitle'] ?? '', $search)
                || containsText($doc['document_code'] ?? '', $search)
                || containsText($doc['abstract'] ?? '', $search)
                || containsText($kw, $search);
            if (!$hit) continue;
        }

        $activePages = array_values(array_filter($doc['pages'] ?? [], fn($p) => empty($p['deleted_at'])));
        $approvedPages = array_values(array_filter($activePages, fn($p) => ($p['status'] ?? '') === 'approved'));
        $pendingPages = array_values(array_filter($activePages, fn($p) => ($p['status'] ?? '') === 'pending_review'));

        $summary = $doc;
        unset($summary['pages']);
        $summary['total_pages'] = count($activePages);
        $summary['approved_page_count'] = count($approvedPages);
        $summary['pending_review_count'] = count($pendingPages);
        $filtered[] = $summary;
    }

    respond(200, [
        'data' => $filtered,
        'meta' => [
            'page' => 1,
            'limit' => 50,
            'total_items' => count($filtered),
            'total_pages' => 1
        ]
    ]);
}

// POST /documents
if ($method === 'POST' && $route === '/documents') {
    requireRoles($auth, ['editor', 'reviewer', 'admin']);
    $body = getRequestBody();
    $errors = [];

    foreach (['document_code' => 'รหัสเอกสาร', 'title' => 'ชื่อเรื่องหลัก', 'document_type' => 'ประเภทเอกสาร', 'script_type' => 'อักษรที่ใช้', 'language' => 'ภาษา'] as $field => $label) {
        if (trim((string)($body[$field] ?? '')) === '') {
            $errors[] = ['field' => $field, 'message' => "กรุณาระบุ{$label}"];
        }
    }
    if (!empty($errors)) {
        respondError(422, 'VALIDATION_ERROR', 'ข้อมูล InfoCard ไม่ครบถ้วน', $errors);
    }

    foreach ($store['documents'] as $existing) {
        if (empty($existing['deleted_at']) && strcasecmp($existing['document_code'], trim($body['document_code'])) === 0) {
            respondError(409, 'DUPLICATE_DOCUMENT_CODE', 'รหัสเอกสารนี้มีอยู่ในระบบแล้ว', [
                ['field' => 'document_code', 'message' => 'รหัสเอกสารซ้ำกับรายการเดิม']
            ]);
        }
    }

    $id = (string)($store['next_doc_id'] ?? (count($store['documents']) + 1001));
    $store['next_doc_id'] = (int)$id + 1;
    $now = date('c');

    $keywords = $body['keywords'] ?? [];
    if (is_string($keywords)) {
        $keywords = array_values(array_filter(array_map('trim', explode(',', $keywords))));
    }

    $imageFolder = normalizeSafeMediaPath($body['image_folder'] ?? null);
    $pageCount = isset($body['page_count']) && $body['page_count'] !== '' ? (int)$body['page_count'] : null;
    if ($pageCount === null && $imageFolder !== null) {
        $detectedFiles = listImagesInFolder($rootDir, $imageFolder);
        if (!empty($detectedFiles)) {
            $pageCount = count($detectedFiles);
        }
    }

    $doc = [
        'id' => $id,
        'document_code' => trim($body['document_code']),
        'title' => trim($body['title']),
        'subtitle' => trim((string)($body['subtitle'] ?? '')) ?: null,
        'document_type' => trim($body['document_type']),
        'script_type' => trim($body['script_type']),
        'language' => trim($body['language']),
        'page_count' => $pageCount,
        'image_folder' => $imageFolder,
        'provenance' => trim((string)($body['provenance'] ?? '')) ?: null,
        'era_or_year' => trim((string)($body['era_or_year'] ?? '')) ?: null,
        'physical_condition' => trim((string)($body['physical_condition'] ?? '')) ?: null,
        'category' => trim((string)($body['category'] ?? '')) ?: null,
        'keywords' => $keywords,
        'abstract' => trim((string)($body['abstract'] ?? '')) ?: null,
        'notes' => trim((string)($body['notes'] ?? '')) ?: null,
        'status' => 'draft',
        'scripture' => is_array($body['scripture'] ?? null) ? $body['scripture'] : null,
        'manuscript_meta' => is_array($body['manuscript_meta'] ?? null) ? $body['manuscript_meta'] : null,
        'created_by' => $auth['user'],
        'updated_by' => $auth['user'],
        'created_at' => $now,
        'updated_at' => $now,
        'deleted_at' => null,
        'pages' => []
    ];

    $store['documents'][] = $doc;
    addAudit($store, $auth, 'document', $id, 'CREATE_INFOCARD', "สร้าง InfoCard: {$doc['document_code']} ({$doc['title']})");
    saveStore($storeFile, $store);

    respond(201, ['data' => $doc]);
}

// Match /documents/{id} and nested routes
if (preg_match('#^/documents/([^/]+)(?:/(status|restore|permanent|pages(?:/(?:reorder|sync-images))?))?$#', $route, $m)) {
    $docId = $m[1];
    $sub = $m[2] ?? '';
    $docIdx = null;
    foreach ($store['documents'] as $i => $d) {
        if ((string)$d['id'] === (string)$docId) {
            $docIdx = $i;
            break;
        }
    }
    if ($docIdx === null) {
        respondError(404, 'NOT_FOUND', 'ไม่พบเอกสารที่ระบุ');
    }

    $doc = &$store['documents'][$docIdx];

    // POST /documents/{id}/restore
    if ($method === 'POST' && $sub === 'restore') {
        requireRoles($auth, ['admin']);
        $doc['deleted_at'] = null;
        $doc['updated_by'] = $auth['user'];
        $doc['updated_at'] = date('c');
        addAudit($store, $auth, 'document', $docId, 'RESTORE_INFOCARD', "กู้คืนเอกสาร: {$doc['document_code']}");
        saveStore($storeFile, $store);
        respond(200, ['data' => $doc]);
    }

    // DELETE /documents/{id}/permanent
    if ($method === 'DELETE' && $sub === 'permanent') {
        requireRoles($auth, ['admin']);
        $code = $doc['document_code'];
        array_splice($store['documents'], $docIdx, 1);
        addAudit($store, $auth, 'document', $docId, 'HARD_DELETE_INFOCARD', "ลบเอกสารถาวร: {$code}");
        saveStore($storeFile, $store);
        respond(204);
    }

    if (!empty($doc['deleted_at']) && $auth['role'] !== 'admin') {
        respondError(404, 'NOT_FOUND', 'ไม่พบเอกสารที่ระบุ');
    }

    // GET /documents/{id}
    if ($method === 'GET' && $sub === '') {
        if ($auth['role'] === 'guest' && $doc['status'] !== 'published') {
            respondError(404, 'NOT_FOUND', 'ไม่พบเอกสารที่เผยแพร่');
        }
        $copy = $doc;
        $pages = array_values(array_filter($copy['pages'] ?? [], fn($p) => empty($p['deleted_at'])));
        if ($auth['role'] === 'guest') {
            $pages = array_values(array_filter($pages, fn($p) => ($p['status'] ?? '') === 'approved'));
        }
        usort($pages, fn($a, $b) => ($a['page_order'] ?? 0) <=> ($b['page_order'] ?? 0));
        $copy['pages'] = $pages;
        respond(200, ['data' => $copy]);
    }

    // PUT/PATCH /documents/{id}
    if (($method === 'PUT' || $method === 'PATCH') && $sub === '') {
        requireRoles($auth, ['editor', 'reviewer', 'admin']);
        $body = getRequestBody();
        $editable = ['document_code', 'title', 'subtitle', 'document_type', 'script_type', 'language', 'page_count', 'image_folder', 'provenance', 'era_or_year', 'physical_condition', 'category', 'abstract', 'notes'];
        foreach ($editable as $f) {
            if (array_key_exists($f, $body)) {
                $val = $body[$f];
                if ($f === 'page_count') {
                    $doc[$f] = ($val === '' || $val === null) ? null : (int)$val;
                } elseif ($f === 'image_folder') {
                    $doc[$f] = normalizeSafeMediaPath(is_string($val) ? $val : null);
                } else {
                    $doc[$f] = is_string($val) ? (trim($val) !== '' ? trim($val) : null) : $val;
                }
            }
        }
        if (array_key_exists('keywords', $body)) {
            $kw = $body['keywords'];
            $doc['keywords'] = is_string($kw)
                ? array_values(array_filter(array_map('trim', explode(',', $kw))))
                : (is_array($kw) ? $kw : []);
        }
        if (array_key_exists('scripture', $body) && is_array($body['scripture'])) {
            $doc['scripture'] = array_merge(is_array($doc['scripture'] ?? null) ? $doc['scripture'] : [], $body['scripture']);
        }
        if (array_key_exists('manuscript_meta', $body) && is_array($body['manuscript_meta'])) {
            $doc['manuscript_meta'] = array_merge(is_array($doc['manuscript_meta'] ?? null) ? $doc['manuscript_meta'] : [], $body['manuscript_meta']);
        }
        $doc['updated_by'] = $auth['user'];
        $doc['updated_at'] = date('c');
        addAudit($store, $auth, 'document', $docId, 'UPDATE_INFOCARD', "แก้ไข InfoCard: {$doc['document_code']}");
        saveStore($storeFile, $store);
        respond(200, ['data' => $doc]);
    }

    // PATCH /documents/{id}/status
    if ($method === 'PATCH' && $sub === 'status') {
        requireRoles($auth, ['reviewer', 'admin']);
        $body = getRequestBody();
        $newStatus = $body['status'] ?? '';
        if (!in_array($newStatus, ['draft', 'published', 'archived'], true)) {
            respondError(422, 'INVALID_STATUS', 'สถานะเอกสารไม่ถูกต้อง');
        }
        $oldStatus = $doc['status'];
        $doc['status'] = $newStatus;
        $doc['updated_by'] = $auth['user'];
        $doc['updated_at'] = date('c');
        addAudit($store, $auth, 'document', $docId, 'CHANGE_DOC_STATUS', "เปลี่ยนสถานะ {$doc['document_code']}: {$oldStatus} → {$newStatus}");
        saveStore($storeFile, $store);
        respond(200, ['data' => $doc]);
    }

    // DELETE /documents/{id} (Soft Delete)
    if ($method === 'DELETE' && $sub === '') {
        requireRoles($auth, ['reviewer', 'admin']);
        $doc['deleted_at'] = date('c');
        $doc['updated_by'] = $auth['user'];
        $doc['updated_at'] = date('c');
        addAudit($store, $auth, 'document', $docId, 'SOFT_DELETE_INFOCARD', "ลบเอกสารแบบ Soft Delete: {$doc['document_code']}");
        saveStore($storeFile, $store);
        respond(204);
    }

    // POST /documents/{id}/pages
    if ($method === 'POST' && $sub === 'pages') {
        requireRoles($auth, ['editor', 'reviewer', 'admin']);
        $body = getRequestBody();
        $label = trim((string)($body['original_page_label'] ?? ''));
        $norm = trim((string)($body['normalized_text'] ?? ''));
        $imageUrl = normalizeSafeMediaPath($body['image_url'] ?? null, true);
        $status = $body['status'] ?? ($norm === '' && $imageUrl !== null ? 'not_started' : 'in_progress');
        if (!in_array($status, ['not_started', 'in_progress', 'pending_review'], true)) {
            $status = 'in_progress';
        }
        if ($label === '' || ($norm === '' && $status !== 'not_started')) {
            respondError(422, 'VALIDATION_ERROR', 'กรุณาระบุเลขหน้าต้นฉบับและข้อความปริวรรต');
        }
        $pageId = (string)($store['next_page_id'] ?? 5010);
        $store['next_page_id'] = (int)$pageId + 1;
        $activePages = array_filter($doc['pages'] ?? [], fn($p) => empty($p['deleted_at']));
        $order = isset($body['page_order']) && (int)$body['page_order'] > 0
            ? (int)$body['page_order']
            : (count($activePages) + 1);
        $now = date('c');

        $footnotes = sanitizeFootnotes($body['footnotes'] ?? []);
        $notesText = trim((string)($body['translation_notes'] ?? '')) ?: formatFootnotesToText($footnotes);

        $page = [
            'id' => $pageId,
            'document_id' => $doc['id'],
            'page_order' => $order,
            'original_page_label' => $label,
            'diplomatic_text' => trim((string)($body['diplomatic_text'] ?? '')) ?: null,
            'normalized_text' => $norm,
            'translation_notes' => $notesText,
            'footnotes' => $footnotes,
            'font_family_hint' => trim((string)($body['font_family_hint'] ?? 'sarabun-standard')),
            'image_url' => $imageUrl,
            'line_guides' => isset($body['line_guides']) && is_array($body['line_guides']) ? $body['line_guides'] : [],
            'line_highlights' => sanitizeLineHighlights($body['line_highlights'] ?? []),
            'status' => $status,
            'review_comment' => null,
            'transcribed_by' => $auth['user'],
            'reviewed_by' => null,
            'reviewed_at' => null,
            'created_at' => $now,
            'updated_at' => $now,
            'deleted_at' => null
        ];
        $doc['pages'][] = $page;
        $store['revisions'][$pageId] = [[
            'version' => 1,
            'diplomatic_text' => $page['diplomatic_text'],
            'normalized_text' => $page['normalized_text'],
            'changed_by' => $auth['user'],
            'changed_at' => $now
        ]];
        addAudit($store, $auth, 'page', $pageId, 'CREATE_PAGE', "เพิ่มหน้าปริวรรต '{$label}' ในเอกสาร {$doc['document_code']}");
        saveStore($storeFile, $store);
        respond(201, ['data' => $page]);
    }

    // POST /documents/{id}/pages/sync-images
    if ($method === 'POST' && $sub === 'pages/sync-images') {
        requireRoles($auth, ['editor', 'reviewer', 'admin']);
        $body = getRequestBody();
        $folder = normalizeSafeMediaPath($body['image_folder'] ?? ($doc['image_folder'] ?? null));
        if ($folder === null) {
            respondError(422, 'NO_IMAGE_FOLDER', 'เอกสารนี้ยังไม่ได้ระบุโฟลเดอร์ภาพ (เช่น ms/JK)');
        }
        $files = listImagesInFolder($rootDir, $folder);
        if (empty($files)) {
            respondError(404, 'NO_IMAGES_FOUND', "ไม่พบไฟล์ภาพ (.jpg/.png/.webp) ในโฟลเดอร์ {$folder}");
        }

        $doc['image_folder'] = $folder;
        $existingUrls = [];
        $maxOrder = 0;
        foreach ($doc['pages'] ?? [] as $p) {
            if (!empty($p['deleted_at'])) continue;
            if (!empty($p['image_url'])) {
                $existingUrls[strtolower($p['image_url'])] = true;
            }
            if ((int)($p['page_order'] ?? 0) > $maxOrder) {
                $maxOrder = (int)$p['page_order'];
            }
        }

        $created = [];
        $skipped = 0;
        $now = date('c');
        foreach ($files as $filePath) {
            if (isset($existingUrls[strtolower($filePath)])) {
                $skipped++;
                continue;
            }
            $maxOrder++;
            $pageId = (string)($store['next_page_id'] ?? 5010);
            $store['next_page_id'] = (int)$pageId + 1;
            $baseLabel = pathinfo($filePath, PATHINFO_FILENAME);

            $page = [
                'id' => $pageId,
                'document_id' => $doc['id'],
                'page_order' => $maxOrder,
                'original_page_label' => $baseLabel,
                'diplomatic_text' => null,
                'normalized_text' => '',
                'translation_notes' => null,
                'font_family_hint' => 'pali-thai-serif',
                'image_url' => $filePath,
                'status' => 'not_started',
                'review_comment' => null,
                'transcribed_by' => $auth['user'],
                'reviewed_by' => null,
                'reviewed_at' => null,
                'created_at' => $now,
                'updated_at' => $now,
                'deleted_at' => null
            ];
            $doc['pages'][] = $page;
            $created[] = $page;
        }

        if (empty($doc['page_count'])) {
            $doc['page_count'] = count($files);
        }
        $doc['updated_by'] = $auth['user'];
        $doc['updated_at'] = $now;

        addAudit(
            $store,
            $auth,
            'document',
            $docId,
            'SYNC_IMAGES',
            "ซิงก์ภาพจาก {$folder} เข้า {$doc['document_code']}: เพิ่มใหม่ " . count($created) . " หน้า (ข้ามที่มีแล้ว {$skipped} หน้า)"
        );
        saveStore($storeFile, $store);

        respond(200, [
            'data' => [
                'image_folder' => $folder,
                'total_images_found' => count($files),
                'created_count' => count($created),
                'skipped_count' => $skipped,
                'created_pages' => $created
            ]
        ]);
    }

    // PUT /documents/{id}/pages/reorder
    if ($method === 'PUT' && $sub === 'pages/reorder') {
        requireRoles($auth, ['editor', 'reviewer', 'admin']);
        $body = getRequestBody();
        $orderedIds = $body['page_ids'] ?? [];
        if (!is_array($orderedIds)) {
            respondError(422, 'VALIDATION_ERROR', 'กรุณาส่งรายการ page_ids');
        }
        $orderMap = [];
        foreach (array_values($orderedIds) as $idx => $pid) {
            $orderMap[(string)$pid] = $idx + 1;
        }
        foreach ($doc['pages'] as &$p) {
            if (isset($orderMap[(string)$p['id']])) {
                $p['page_order'] = $orderMap[(string)$p['id']];
                $p['updated_at'] = date('c');
            }
        }
        unset($p);
        addAudit($store, $auth, 'document', $docId, 'REORDER_PAGES', "จัดเรียงลำดับหน้าปริวรรตใหม่ใน {$doc['document_code']}");
        saveStore($storeFile, $store);
        respond(200, ['data' => ['reordered' => true]]);
    }
}

// Match /pages/{pageId} and nested routes
if (preg_match('#^/pages/([^/]+)(?:/(status|revisions))?$#', $route, $m)) {
    $pageId = $m[1];
    $sub = $m[2] ?? '';
    $foundDocIdx = null;
    $foundPageIdx = null;

    foreach ($store['documents'] as $di => $d) {
        foreach (($d['pages'] ?? []) as $pi => $p) {
            if ((string)$p['id'] === (string)$pageId && empty($p['deleted_at'])) {
                $foundDocIdx = $di;
                $foundPageIdx = $pi;
                break 2;
            }
        }
    }

    if ($foundDocIdx === null) {
        respondError(404, 'NOT_FOUND', 'ไม่พบหน้าปริวรรตที่ระบุ');
    }

    $doc = &$store['documents'][$foundDocIdx];
    $page = &$doc['pages'][$foundPageIdx];

    if ($method === 'GET' && $sub === '') {
        if ($auth['role'] === 'guest' && (($doc['status'] ?? '') !== 'published' || ($page['status'] ?? '') !== 'approved')) {
            respondError(404, 'NOT_FOUND', 'ไม่พบหน้าปริวรรตที่เผยแพร่');
        }
        respond(200, ['data' => $page]);
    }

    if ($method === 'GET' && $sub === 'revisions') {
        requireRoles($auth, ['editor', 'reviewer', 'admin']);
        $revs = $store['revisions'][$pageId] ?? [[
            'version' => 1,
            'diplomatic_text' => $page['diplomatic_text'],
            'normalized_text' => $page['normalized_text'],
            'changed_by' => $page['transcribed_by'] ?? 'system',
            'changed_at' => $page['updated_at'] ?? $page['created_at']
        ]];
        respond(200, ['data' => $revs]);
    }

    if (($method === 'PUT' || $method === 'PATCH') && $sub === '') {
        requireRoles($auth, ['editor', 'reviewer', 'admin']);
        $body = getRequestBody();
        foreach (['original_page_label', 'diplomatic_text', 'normalized_text', 'translation_notes', 'font_family_hint', 'image_url', 'page_order'] as $f) {
            if (array_key_exists($f, $body)) {
                if ($f === 'page_order') {
                    $page[$f] = (int)$body[$f];
                } elseif ($f === 'image_url') {
                    $page[$f] = normalizeSafeMediaPath(is_string($body[$f]) ? $body[$f] : null, true);
                } elseif ($f === 'normalized_text') {
                    $page[$f] = trim((string)$body[$f]);
                } else {
                    $page[$f] = trim((string)$body[$f]) !== '' ? trim((string)$body[$f]) : null;
                }
            }
        }
        if (array_key_exists('line_guides', $body) && is_array($body['line_guides'])) {
            $page['line_guides'] = $body['line_guides'];
        }
        if (array_key_exists('line_highlights', $body)) {
            $page['line_highlights'] = sanitizeLineHighlights($body['line_highlights']);
        }
        if (array_key_exists('footnotes', $body)) {
            $page['footnotes'] = sanitizeFootnotes($body['footnotes']);
            if (!array_key_exists('translation_notes', $body) || trim((string)$body['translation_notes']) === '') {
                $page['translation_notes'] = formatFootnotesToText($page['footnotes']);
            }
        }
        if (($page['status'] ?? '') === 'not_started' && trim((string)($page['normalized_text'] ?? '')) !== '') {
            $page['status'] = 'in_progress';
        }
        $page['updated_at'] = date('c');
        $page['transcribed_by'] = $auth['user'];

        $revs = $store['revisions'][$pageId] ?? [];
        $revs[] = [
            'version' => count($revs) + 1,
            'diplomatic_text' => $page['diplomatic_text'],
            'normalized_text' => $page['normalized_text'],
            'changed_by' => $auth['user'],
            'changed_at' => $page['updated_at']
        ];
        $store['revisions'][$pageId] = $revs;

        addAudit($store, $auth, 'page', $pageId, 'UPDATE_PAGE', "แก้ไขหน้าปริวรรต '{$page['original_page_label']}' ({$doc['document_code']})");
        saveStore($storeFile, $store);
        respond(200, ['data' => $page]);
    }

    if ($method === 'PATCH' && $sub === 'status') {
        requireRoles($auth, ['editor', 'reviewer', 'admin']);
        $body = getRequestBody();
        $newStatus = $body['status'] ?? '';
        $comment = trim((string)($body['review_comment'] ?? ''));

        if ($auth['role'] === 'editor' && !in_array($newStatus, ['in_progress', 'pending_review'], true)) {
            respondError(403, 'FORBIDDEN', 'Editor สามารถส่งตรวจทานได้เท่านั้น ไม่สามารถอนุมัติหรือปฏิเสธเองได้');
        }
        if ($newStatus === 'needs_revision' && $comment === '') {
            respondError(422, 'COMMENT_REQUIRED', 'กรุณาระบุความเห็นผู้ตรวจทานเมื่อส่งกลับแก้ไข');
        }

        $oldStatus = $page['status'];
        $page['status'] = $newStatus;
        if (in_array($newStatus, ['approved', 'needs_revision'], true)) {
            $page['reviewed_by'] = $auth['user'];
            $page['reviewed_at'] = date('c');
            $page['review_comment'] = $comment !== '' ? $comment : $page['review_comment'];
        }
        $page['updated_at'] = date('c');

        addAudit($store, $auth, 'page', $pageId, 'CHANGE_PAGE_STATUS', "เปลี่ยนสถานะหน้า '{$page['original_page_label']}': {$oldStatus} → {$newStatus}");
        saveStore($storeFile, $store);
        respond(200, ['data' => $page]);
    }

    if ($method === 'DELETE' && $sub === '') {
        requireRoles($auth, ['editor', 'reviewer', 'admin']);
        if ($auth['role'] === 'editor' && $page['status'] === 'approved') {
            respondError(403, 'FORBIDDEN', 'Editor ไม่สามารถลบหน้าที่ผ่านการอนุมัติแล้วได้');
        }
        $page['deleted_at'] = date('c');
        addAudit($store, $auth, 'page', $pageId, 'DELETE_PAGE', "ลบหน้าปริวรรต '{$page['original_page_label']}' ({$doc['document_code']})");
        saveStore($storeFile, $store);
        respond(204);
    }
}

respondError(404, 'ENDPOINT_NOT_FOUND', "ไม่พบ API Endpoint: {$method} {$route}");
