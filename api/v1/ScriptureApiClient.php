<?php
/**
 * Scripture API Client & Data Mapper for DMR
 * Connects DMR REST API v1 to https://scripture.dhammakaya.network/api/...
 * Supports full CRUD for Resources (InfoCard), Manuscript metadata, Pages, and Contents,
 * plus a local overlay store (data/scripture_overlay.json) for DMR-specific UI data
 * such as line_guides, font_family_hint, and local revision snapshots.
 */

declare(strict_types=1);

class ScriptureApiException extends RuntimeException
{
    public int $httpStatus;
    public string $errorCode;
    public array $details;

    public function __construct(
        string $message,
        int $httpStatus = 502,
        string $errorCode = 'UPSTREAM_ERROR',
        array $details = []
    ) {
        parent::__construct($message, $httpStatus);
        $this->httpStatus = $httpStatus;
        $this->errorCode = $errorCode;
        $this->details = $details;
    }
}

class ScriptureApiClient
{
    private string $baseUrl;
    private string $authType;
    private string $authHeader;
    private string $apiKey;
    private string $username;
    private string $password;
    private int $timeout;
    private bool $verifySsl;
    private int $defaultPageSize;
    private string $orderBy;
    private string $overlayFile;
    private array $overlay;

    public function __construct(array $config, string $overlayFile)
    {
        $this->baseUrl = rtrim(trim((string)($config['base_url'] ?? 'https://scripture.dhammakaya.network')), '/');
        $this->authType = (string)($config['auth_type'] ?? 'apikey_header');
        $this->authHeader = trim((string)($config['auth_header'] ?? 'ApiKey')) ?: 'ApiKey';
        $this->apiKey = (string)($config['api_key'] ?? '');
        $this->username = (string)($config['username'] ?? '');
        $this->password = (string)($config['password'] ?? '');
        $this->timeout = max(3, min(60, (int)($config['timeout_seconds'] ?? 15)));
        $this->verifySsl = (bool)($config['verify_ssl'] ?? true);
        $this->defaultPageSize = max(5, min(200, (int)($config['default_page_size'] ?? 30)));
        $this->orderBy = trim((string)($config['order_by'] ?? 'IdDesc')) ?: 'IdDesc';
        $this->overlayFile = $overlayFile;
        $this->overlay = $this->loadOverlay();
    }

    private function loadOverlay(): array
    {
        if (!file_exists($this->overlayFile)) {
            return ['documents' => [], 'pages' => [], 'revisions' => []];
        }
        $decoded = json_decode((string)file_get_contents($this->overlayFile), true);
        if (!is_array($decoded)) {
            return ['documents' => [], 'pages' => [], 'revisions' => []];
        }
        $decoded['documents'] = is_array($decoded['documents'] ?? null) ? $decoded['documents'] : [];
        $decoded['pages'] = is_array($decoded['pages'] ?? null) ? $decoded['pages'] : [];
        $decoded['revisions'] = is_array($decoded['revisions'] ?? null) ? $decoded['revisions'] : [];
        return $decoded;
    }

    private function saveOverlay(): void
    {
        $dir = dirname($this->overlayFile);
        if (!is_dir($dir)) {
            mkdir($dir, 0777, true);
        }
        file_put_contents(
            $this->overlayFile,
            json_encode($this->overlay, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE)
        );
    }

    public function getPageRevisions(string $pageId): array
    {
        return $this->overlay['revisions'][$pageId] ?? [];
    }

    private function appendPageRevision(string $pageId, ?string $diplomatic, string $normalized, string $actor): void
    {
        $revs = $this->overlay['revisions'][$pageId] ?? [];
        $revs[] = [
            'version' => count($revs) + 1,
            'diplomatic_text' => $diplomatic,
            'normalized_text' => $normalized,
            'changed_by' => $actor,
            'changed_at' => date('c')
        ];
        $this->overlay['revisions'][$pageId] = array_slice($revs, -30);
        $this->saveOverlay();
    }

    // -------------------------------------------------------------------------
    // HTTP Transport
    // -------------------------------------------------------------------------

    /**
     * Send an HTTP request to Scripture API and decode JSON response.
     *
     * @return array{status: int, body: mixed, raw: string, elapsed_ms: int}
     */
    public function request(string $method, string $path, array $query = [], $body = null): array
    {
        if ($this->baseUrl === '') {
            throw new ScriptureApiException('ยังไม่ได้กำหนด Base URL ของ Scripture API', 422, 'CONFIG_ERROR');
        }

        $method = strtoupper($method);
        $url = $this->baseUrl . '/' . ltrim($path, '/');

        // Filter empty query values
        $cleanQuery = [];
        foreach ($query as $k => $v) {
            if ($v !== null && $v !== '') {
                $cleanQuery[$k] = $v;
            }
        }

        $headers = [
            'Accept: application/json',
            'User-Agent: DMR-Manuscript-Archive/1.0'
        ];

        // Inject Authentication
        if ($this->authType === 'bearer' && $this->apiKey !== '') {
            $headers[] = 'Authorization: Bearer ' . $this->apiKey;
        } elseif ($this->authType === 'apikey_header' && $this->apiKey !== '') {
            $headers[] = $this->authHeader . ': ' . $this->apiKey;
        } elseif ($this->authType === 'apikey_query' && $this->apiKey !== '') {
            $cleanQuery[$this->authHeader] = $this->apiKey;
        } elseif ($this->authType === 'basic' && $this->username !== '') {
            $headers[] = 'Authorization: Basic ' . base64_encode($this->username . ':' . $this->password);
        } elseif ($this->authType === 'cookie' && $this->apiKey !== '') {
            $headers[] = 'Cookie: ' . $this->apiKey;
        }

        if (!empty($cleanQuery)) {
            $sep = str_contains($url, '?') ? '&' : '?';
            $url .= $sep . http_build_query($cleanQuery);
        }

        $jsonBody = null;
        if ($body !== null) {
            $jsonBody = json_encode($body, JSON_UNESCAPED_UNICODE);
            $headers[] = 'Content-Type: application/json; charset=utf-8';
        }

        $started = microtime(true);

        if (function_exists('curl_init')) {
            $res = $this->requestViaCurl($method, $url, $headers, $jsonBody);
        } else {
            $res = $this->requestViaStream($method, $url, $headers, $jsonBody);
        }

        $elapsedMs = (int)round((microtime(true) - $started) * 1000);
        $status = $res['status'];
        $raw = $res['raw'];
        $decoded = null;
        if ($raw !== '') {
            $tmp = json_decode($raw, true);
            $decoded = (json_last_error() === JSON_ERROR_NONE) ? $tmp : $raw;
        }

        if ($status >= 400) {
            $upstreamMsg = $this->extractUpstreamError($decoded, $raw, $status);
            $mappedStatus = ($status === 401 || $status === 403 || $status === 404 || $status === 409 || $status === 422)
                ? $status
                : 502;
            throw new ScriptureApiException(
                "Scripture API ตอบกลับ HTTP {$status}: {$upstreamMsg}",
                $mappedStatus,
                'SCRIPTURE_API_HTTP_' . $status,
                [
                    ['field' => 'upstream', 'message' => "{$method} {$path} → HTTP {$status}"],
                    ['field' => 'response', 'message' => mb_substr($upstreamMsg, 0, 300, 'UTF-8')]
                ]
            );
        }

        return [
            'status' => $status,
            'body' => $decoded,
            'raw' => $raw,
            'elapsed_ms' => $elapsedMs
        ];
    }

    private function requestViaCurl(string $method, string $url, array $headers, ?string $jsonBody): array
    {
        $ch = curl_init($url);
        if ($ch === false) {
            throw new ScriptureApiException('ไม่สามารถเริ่มต้น cURL ได้', 500, 'CURL_INIT_FAILED');
        }

        curl_setopt_array($ch, [
            CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_TIMEOUT => $this->timeout,
            CURLOPT_CONNECTTIMEOUT => min(10, $this->timeout),
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS => 3,
            CURLOPT_SSL_VERIFYPEER => $this->verifySsl,
            CURLOPT_SSL_VERIFYHOST => $this->verifySsl ? 2 : 0
        ]);

        if ($jsonBody !== null) {
            curl_setopt($ch, CURLOPT_POSTFIELDS, $jsonBody);
        } elseif (in_array($method, ['POST', 'PUT', 'PATCH'], true)) {
            curl_setopt($ch, CURLOPT_POSTFIELDS, '');
        }

        $raw = curl_exec($ch);
        if ($raw === false) {
            $err = curl_error($ch);
            $errno = curl_errno($ch);
            curl_close($ch);
            throw new ScriptureApiException(
                "ไม่สามารถเชื่อมต่อ Scripture API ({$this->baseUrl}): {$err}",
                502,
                'UPSTREAM_UNREACHABLE',
                [['field' => 'network', 'message' => "cURL error #{$errno}: {$err}"]]
            );
        }

        $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        return ['status' => $status, 'raw' => (string)$raw];
    }

    private function requestViaStream(string $method, string $url, array $headers, ?string $jsonBody): array
    {
        $opts = [
            'http' => [
                'method' => $method,
                'header' => implode("\r\n", $headers),
                'timeout' => $this->timeout,
                'ignore_errors' => true
            ],
            'ssl' => [
                'verify_peer' => $this->verifySsl,
                'verify_peer_name' => $this->verifySsl
            ]
        ];
        if ($jsonBody !== null) {
            $opts['http']['content'] = $jsonBody;
        }
        $context = stream_context_create($opts);
        $raw = @file_get_contents($url, false, $context);
        if ($raw === false) {
            $lastErr = error_get_last()['message'] ?? 'Unknown network error';
            throw new ScriptureApiException(
                "ไม่สามารถเชื่อมต่อ Scripture API ({$this->baseUrl}): {$lastErr}",
                502,
                'UPSTREAM_UNREACHABLE',
                [['field' => 'network', 'message' => $lastErr]]
            );
        }
        $status = 200;
        if (isset($http_response_header) && is_array($http_response_header)) {
            foreach ($http_response_header as $line) {
                if (preg_match('#^HTTP/\S+\s+(\d{3})#i', $line, $m)) {
                    $status = (int)$m[1];
                }
            }
        }
        return ['status' => $status, 'raw' => (string)$raw];
    }

    private function extractUpstreamError($decoded, string $raw, int $status): string
    {
        if (is_array($decoded)) {
            foreach (['Message', 'message', 'ExceptionMessage', 'MessageDetail', 'error_description', 'title'] as $k) {
                if (!empty($decoded[$k]) && is_string($decoded[$k])) {
                    return $decoded[$k];
                }
            }
            if (!empty($decoded['ModelState']) && is_array($decoded['ModelState'])) {
                $parts = [];
                foreach ($decoded['ModelState'] as $field => $msgs) {
                    $parts[] = $field . ': ' . (is_array($msgs) ? implode(', ', $msgs) : (string)$msgs);
                }
                if (!empty($parts)) {
                    return implode(' | ', $parts);
                }
            }
        }
        $trimmed = trim(strip_tags($raw));
        return $trimmed !== '' ? mb_substr($trimmed, 0, 260, 'UTF-8') : "HTTP {$status}";
    }

    private function unwrapList($body): array
    {
        if (!is_array($body)) {
            return [];
        }
        if (empty($body)) {
            return [];
        }
        // Check if sequential list (PHP 8.0 compatible check)
        if (array_keys($body) === range(0, count($body) - 1)) {
            return $body;
        }
        foreach (['Items', 'items', 'Data', 'data', 'Results', 'results', 'Records', 'records', 'List', 'list'] as $key) {
            if (isset($body[$key]) && is_array($body[$key])) {
                return $body[$key];
            }
        }
        // Single associative object returned where list expected
        if (isset($body['Id']) || isset($body['id'])) {
            return [$body];
        }
        return [];
    }

    private function resolveImageUrl(?string $raw): ?string
    {
        $val = trim((string)$raw);
        if ($val === '') {
            return null;
        }
        if (preg_match('#^https?://#i', $val)) {
            return $val;
        }
        if (str_starts_with($val, 'ms/')) {
            return $val;
        }
        if (str_starts_with($val, '//')) {
            return 'https:' . $val;
        }
        if (str_starts_with($val, '/')) {
            return $this->baseUrl . $val;
        }
        return $this->baseUrl . '/' . $val;
    }

    // -------------------------------------------------------------------------
    // Connection Test
    // -------------------------------------------------------------------------

    public function testConnection(): array
    {
        $result = [
            'base_url' => $this->baseUrl,
            'auth_type' => $this->authType,
            'reachable' => false,
            'browse_status' => null,
            'browse_elapsed_ms' => null,
            'sample_count' => 0,
            'sample_titles' => [],
            'auth_checked' => false,
            'auth_user' => null,
            'auth_error' => null,
            'error' => null
        ];

        try {
            $browse = $this->request('GET', 'api/Resources/Browse', [
                'orderBy' => $this->orderBy,
                'pageSize' => 3,
                'page' => 1
            ]);
            $items = $this->unwrapList($browse['body']);
            $result['reachable'] = true;
            $result['browse_status'] = $browse['status'];
            $result['browse_elapsed_ms'] = $browse['elapsed_ms'];
            $result['sample_count'] = count($items);
            foreach ($items as $item) {
                if (is_array($item)) {
                    $id = $item['Id'] ?? $item['id'] ?? '?';
                    $title = $item['Title'] ?? $item['title'] ?? '(ไม่มีชื่อเรื่อง)';
                    $result['sample_titles'][] = "#{$id}: {$title}";
                }
            }
        } catch (ScriptureApiException $e) {
            $result['error'] = $e->getMessage();
            $result['browse_status'] = $e->httpStatus;
            return $result;
        }

        if ($this->authType !== 'none') {
            $result['auth_checked'] = true;
            try {
                $me = $this->request('GET', 'api/Users/Me');
                if (is_array($me['body'])) {
                    $result['auth_user'] = $me['body']['Username']
                        ?? $me['body']['UserName']
                        ?? $me['body']['Name']
                        ?? $me['body']['Email']
                        ?? ('User #' . ($me['body']['Id'] ?? 'OK'));
                } else {
                    $result['auth_user'] = 'Authenticated';
                }
            } catch (ScriptureApiException $e) {
                $result['auth_error'] = $e->getMessage();
            }
        }

        return $result;
    }

    // -------------------------------------------------------------------------
    // Resource <-> DMR Document Mapping
    // -------------------------------------------------------------------------

    private function mapResourceToDmr(array $r, ?array $pages = null, ?array $manuscript = null): array
    {
        $id = (string)($r['Id'] ?? $r['id'] ?? '');
        $docOverlay = $this->overlay['documents'][$id] ?? [];

        $code = trim((string)($r['Code'] ?? ''));
        if ($code === '') {
            $code = trim((string)($r['LocalCode'] ?? $r['CallNumber'] ?? "RES-{$id}"));
        }

        $isPrivate = !empty($r['Private']);
        $status = $isPrivate ? 'draft' : 'published';

        $keywordsRaw = $r['Keyword'] ?? '';
        $keywords = [];
        if (is_string($keywordsRaw) && trim($keywordsRaw) !== '') {
            $keywords = array_values(array_filter(array_map('trim', preg_split('/[,;]+/u', $keywordsRaw) ?: [])));
        } elseif (is_array($keywordsRaw)) {
            $keywords = $keywordsRaw;
        }

        $eraParts = [];
        if (!empty($r['Date'])) {
            $eraParts[] = trim((string)$r['Date']);
        }
        if (!empty($r['Year']) && (string)$r['Year'] !== '0') {
            $yearStr = (string)$r['Year'];
            if (empty($eraParts) || !str_contains($eraParts[0], $yearStr)) {
                $eraParts[] = $yearStr;
            }
        }

        $provParts = [];
        if (!empty($r['Location'])) {
            $provParts[] = trim((string)$r['Location']);
        }
        if (!empty($r['Owner'])) {
            $provParts[] = 'ผู้ครอบครอง: ' . trim((string)$r['Owner']);
        }

        $doc = [
            'id' => $id,
            'source' => 'scripture_api',
            'document_code' => $code,
            'title' => (string)($r['Title'] ?? '(ไม่มีชื่อเรื่อง)'),
            'subtitle' => !empty($r['Edition']) ? (string)$r['Edition'] : null,
            'document_type' => (string)($r['Type'] ?? 'ไม่ระบุประเภท'),
            'script_type' => (string)($r['Script'] ?? 'ไม่ระบุอักษร'),
            'language' => (string)($r['Language'] ?? 'ไม่ระบุภาษา'),
            'page_count' => isset($docOverlay['page_count']) ? (int)$docOverlay['page_count'] : null,
            'image_folder' => $docOverlay['image_folder'] ?? null,
            'provenance' => !empty($provParts) ? implode(' • ', $provParts) : null,
            'era_or_year' => !empty($eraParts) ? implode(' / ', $eraParts) : null,
            'physical_condition' => !empty($r['Characteristic']) ? (string)$r['Characteristic'] : null,
            'category' => !empty($r['Subject']) ? (string)$r['Subject'] : null,
            'keywords' => $keywords,
            'abstract' => !empty($r['Abstract']) ? (string)$r['Abstract'] : null,
            'notes' => !empty($r['Description']) ? (string)$r['Description'] : null,
            'status' => $status,
            'created_by' => !empty($r['Person']) ? (string)$r['Person'] : (!empty($r['Author']) ? (string)$r['Author'] : 'Scripture API'),
            'updated_by' => 'Scripture API',
            'created_at' => $r['CreatedDate'] ?? $r['CreatedAt'] ?? null,
            'updated_at' => $r['UpdatedDate'] ?? $r['ModifiedDate'] ?? $r['UpdatedAt'] ?? null,
            'deleted_at' => null,
            // Extended Scripture API Resource fields
            'scripture' => [
                'Id' => isset($r['Id']) ? (int)$r['Id'] : (int)$id,
                'Code' => $r['Code'] ?? null,
                'LocalCode' => $r['LocalCode'] ?? null,
                'CallNumber' => $r['CallNumber'] ?? null,
                'LocationId' => $r['LocationId'] ?? null,
                'Location' => $r['Location'] ?? null,
                'PersonId' => $r['PersonId'] ?? null,
                'Person' => $r['Person'] ?? null,
                'AuthorId' => $r['AuthorId'] ?? null,
                'Author' => $r['Author'] ?? null,
                'CoAuthor' => $r['CoAuthor'] ?? null,
                'OwnerId' => $r['OwnerId'] ?? null,
                'Owner' => $r['Owner'] ?? null,
                'PublisherId' => $r['PublisherId'] ?? null,
                'Publisher' => $r['Publisher'] ?? null,
                'PublisherProvince' => $r['PublisherProvince'] ?? null,
                'Edition' => $r['Edition'] ?? null,
                'Volume' => $r['Volume'] ?? null,
                'Date' => $r['Date'] ?? null,
                'Year' => $r['Year'] ?? null,
                'LCC' => $r['LCC'] ?? null,
                'DDC' => $r['DDC'] ?? null,
                'ISBN13' => $r['ISBN13'] ?? null,
                'ISBN10' => $r['ISBN10'] ?? null,
                'ISSN' => $r['ISSN'] ?? null,
                'OCLC' => $r['OCLC'] ?? null,
                'TableOfContent' => $r['TableOfContent'] ?? null,
                'CoverUrl' => $this->resolveImageUrl($r['CoverUrl'] ?? null),
                'CoverUrlRaw' => $r['CoverUrl'] ?? null,
                'SourceUrl' => $r['SourceUrl'] ?? null,
                'FileUrl' => $r['FileUrl'] ?? null,
                'Private' => $isPrivate,
                'Lock' => !empty($r['Lock'])
            ],
            'manuscript_meta' => $manuscript
        ];

        if ($pages !== null) {
            $doc['pages'] = $pages;
            $doc['total_pages'] = count($pages);
            $doc['approved_page_count'] = count(array_filter($pages, fn($p) => ($p['status'] ?? '') === 'approved'));
            $doc['pending_review_count'] = count(array_filter($pages, fn($p) => ($p['status'] ?? '') === 'pending_review'));
            if ($doc['page_count'] === null && count($pages) > 0) {
                $doc['page_count'] = count($pages);
            }
        } else {
            $doc['total_pages'] = $docOverlay['cached_total_pages'] ?? null;
            $doc['approved_page_count'] = $docOverlay['cached_approved_pages'] ?? null;
            $doc['pending_review_count'] = 0;
        }

        return $doc;
    }

    private function mapDmrToResourcePayload(array $body, array $existing = []): array
    {
        $ext = is_array($body['scripture'] ?? null) ? $body['scripture'] : [];

        $keywords = $body['keywords'] ?? ($existing['Keyword'] ?? '');
        if (is_array($keywords)) {
            $keywords = implode(', ', array_filter(array_map('trim', $keywords)));
        }

        $location = array_key_exists('Location', $ext)
            ? $ext['Location']
            : ($body['provenance'] ?? ($existing['Location'] ?? null));
        if (is_string($location) && str_contains($location, ' • ผู้ครอบครอง:')) {
            $location = trim(explode(' • ผู้ครอบครอง:', $location, 2)[0]);
        }

        $dateVal = array_key_exists('Date', $ext)
            ? $ext['Date']
            : ($body['era_or_year'] ?? ($existing['Date'] ?? null));

        $yearVal = array_key_exists('Year', $ext) && $ext['Year'] !== '' && $ext['Year'] !== null
            ? (int)$ext['Year']
            : ($existing['Year'] ?? null);

        $volumeVal = array_key_exists('Volume', $ext) && $ext['Volume'] !== '' && $ext['Volume'] !== null
            ? (float)$ext['Volume']
            : ($existing['Volume'] ?? null);

        $privateVal = array_key_exists('Private', $ext)
            ? (bool)$ext['Private']
            : (isset($body['status']) ? ($body['status'] !== 'published') : (bool)($existing['Private'] ?? true));

        $lockVal = array_key_exists('Lock', $ext)
            ? (bool)$ext['Lock']
            : (bool)($existing['Lock'] ?? false);

        $payload = array_merge($existing, [
            'Code' => trim((string)($body['document_code'] ?? ($existing['Code'] ?? ''))),
            'LocalCode' => $this->nullableString($ext['LocalCode'] ?? ($existing['LocalCode'] ?? null)),
            'Location' => $this->nullableString($location),
            'Type' => $this->nullableString($body['document_type'] ?? ($existing['Type'] ?? null)),
            'Title' => trim((string)($body['title'] ?? ($existing['Title'] ?? ''))),
            'Author' => $this->nullableString($ext['Author'] ?? ($existing['Author'] ?? null)),
            'CoAuthor' => $this->nullableString($ext['CoAuthor'] ?? ($existing['CoAuthor'] ?? null)),
            'Owner' => $this->nullableString($ext['Owner'] ?? ($existing['Owner'] ?? null)),
            'Publisher' => $this->nullableString($ext['Publisher'] ?? ($existing['Publisher'] ?? null)),
            'PublisherProvince' => $this->nullableString($ext['PublisherProvince'] ?? ($existing['PublisherProvince'] ?? null)),
            'Edition' => $this->nullableString($ext['Edition'] ?? ($body['subtitle'] ?? ($existing['Edition'] ?? null))),
            'Volume' => $volumeVal,
            'Date' => $this->nullableString($dateVal),
            'Year' => $yearVal,
            'Language' => $this->nullableString($body['language'] ?? ($existing['Language'] ?? null)),
            'Script' => $this->nullableString($body['script_type'] ?? ($existing['Script'] ?? null)),
            'Subject' => $this->nullableString($body['category'] ?? ($existing['Subject'] ?? null)),
            'Keyword' => $this->nullableString(is_string($keywords) ? $keywords : ''),
            'CallNumber' => $this->nullableString($ext['CallNumber'] ?? ($existing['CallNumber'] ?? null)),
            'Characteristic' => $this->nullableString($body['physical_condition'] ?? ($existing['Characteristic'] ?? null)),
            'Abstract' => $this->nullableString($body['abstract'] ?? ($existing['Abstract'] ?? null)),
            'TableOfContent' => $this->nullableString($ext['TableOfContent'] ?? ($existing['TableOfContent'] ?? null)),
            'Description' => $this->nullableString($body['notes'] ?? ($existing['Description'] ?? null)),
            'CoverUrl' => $this->nullableString($ext['CoverUrl'] ?? ($existing['CoverUrl'] ?? null)),
            'SourceUrl' => $this->nullableString($ext['SourceUrl'] ?? ($existing['SourceUrl'] ?? null)),
            'FileUrl' => $this->nullableString($ext['FileUrl'] ?? ($existing['FileUrl'] ?? null)),
            'Private' => $privateVal,
            'Lock' => $lockVal
        ]);

        // Ensure Id is integer when updating
        if (isset($existing['Id'])) {
            $payload['Id'] = (int)$existing['Id'];
        } else {
            unset($payload['Id']);
        }

        return $payload;
    }

    private function nullableString($val): ?string
    {
        if ($val === null) {
            return null;
        }
        $s = trim((string)$val);
        return $s === '' ? null : $s;
    }

    // -------------------------------------------------------------------------
    // Page & Content <-> DMR Page Mapping
    // -------------------------------------------------------------------------

    private function sortContents(array $contents): array
    {
        usort($contents, function ($a, $b) {
            foreach (['SectionOrder', 'ColumnOrder', 'LineOrder', 'TextOrder', 'Id'] as $field) {
                $va = (float)($a[$field] ?? 0);
                $vb = (float)($b[$field] ?? 0);
                if ($va !== $vb) {
                    return $va <=> $vb;
                }
            }
            return 0;
        });
        return $contents;
    }

    private function mapPageToDmr(array $p, ?array $contents = null): array
    {
        $pageId = (string)($p['Id'] ?? $p['id'] ?? '');
        $resId = (string)($p['ResourceId'] ?? $p['resourceId'] ?? '');
        $ov = $this->overlay['pages'][$pageId] ?? [];

        $section = trim((string)($p['Section'] ?? ''));
        $number = trim((string)($p['Number'] ?? ''));
        $caption = trim((string)($p['Caption'] ?? ''));
        $label = trim($section !== '' && $number !== '' ? "{$section} {$number}" : ($number !== '' ? $number : ($caption !== '' ? $caption : "หน้า {$pageId}")));

        $lines = [];
        $footnotes = [];
        $contentIds = [];
        $contentsLoaded = ($contents !== null);

        if ($contents !== null) {
            $sorted = $this->sortContents($contents);
            foreach ($sorted as $idx => $c) {
                $lines[] = (string)($c['Text'] ?? '');
                $contentIds[] = $c['Id'] ?? null;
                $fnRef = trim((string)($c['FootnoteReference'] ?? ''));
                $fnText = trim((string)($c['FootnoteText'] ?? ''));
                $cDesc = trim((string)($c['Description'] ?? ''));
                if ($fnText !== '') {
                    $prefix = $fnRef !== '' ? "[{$fnRef}] " : ('[บ.' . ($idx + 1) . '] ');
                    $footnotes[] = $prefix . $fnText;
                } elseif ($cDesc !== '') {
                    $footnotes[] = '[บ.' . ($idx + 1) . '] ' . $cDesc;
                }
            }
        }

        $normalizedText = implode("\n", $lines);
        $notesParts = [];
        if (!empty($p['Description'])) {
            $notesParts[] = trim((string)$p['Description']);
        }
        if (!empty($footnotes)) {
            $notesParts[] = implode("\n", $footnotes);
        }
        $translationNotes = !empty($notesParts) ? implode("\n", $notesParts) : null;

        $isPrivate = !empty($p['Private']);
        if (!empty($ov['status'])) {
            $status = (string)$ov['status'];
        } elseif (!$isPrivate) {
            $status = 'approved';
        } elseif ($contentsLoaded && trim($normalizedText) === '') {
            $status = 'not_started';
        } else {
            $status = 'in_progress';
        }

        return [
            'id' => $pageId,
            'document_id' => $resId,
            'page_order' => isset($p['Order']) ? (float)$p['Order'] : 1,
            'original_page_label' => $label,
            'diplomatic_text' => null,
            'normalized_text' => $normalizedText,
            'translation_notes' => $translationNotes,
            'footnotes' => is_array($ov['footnotes'] ?? null) ? $ov['footnotes'] : [],
            'font_family_hint' => (string)($ov['font_family_hint'] ?? 'pali-thai-serif'),
            'image_url' => $this->resolveImageUrl($p['ImageUrl'] ?? null),
            'image_url_raw' => $p['ImageUrl'] ?? null,
            'line_guides' => is_array($ov['line_guides'] ?? null) ? $ov['line_guides'] : [],
            'line_highlights' => is_array($ov['line_highlights'] ?? null) ? $ov['line_highlights'] : [],
            'status' => $status,
            'review_comment' => $ov['review_comment'] ?? null,
            'transcribed_by' => $ov['transcribed_by'] ?? 'Scripture API',
            'reviewed_by' => $ov['reviewed_by'] ?? null,
            'reviewed_at' => $ov['reviewed_at'] ?? null,
            'created_at' => $p['CreatedDate'] ?? null,
            'updated_at' => $p['UpdatedDate'] ?? $ov['updated_at'] ?? null,
            'deleted_at' => null,
            'contents_loaded' => $contentsLoaded,
            'content_ids' => $contentIds,
            'scripture_page' => [
                'Id' => isset($p['Id']) ? (int)$p['Id'] : (int)$pageId,
                'ResourceId' => isset($p['ResourceId']) ? (int)$p['ResourceId'] : (int)$resId,
                'Order' => $p['Order'] ?? 1,
                'Section' => $p['Section'] ?? null,
                'Number' => $p['Number'] ?? null,
                'Caption' => $p['Caption'] ?? null,
                'HeaderLeft' => $p['HeaderLeft'] ?? null,
                'HeaderCenter' => $p['HeaderCenter'] ?? null,
                'HeaderRight' => $p['HeaderRight'] ?? null,
                'FooterLeft' => $p['FooterLeft'] ?? null,
                'FooterCenter' => $p['FooterCenter'] ?? null,
                'FooterRight' => $p['FooterRight'] ?? null,
                'Description' => $p['Description'] ?? null,
                'TextFormat' => $p['TextFormat'] ?? null,
                'ImageUrl' => $p['ImageUrl'] ?? null,
                'Private' => $isPrivate
            ]
        ];
    }

    // -------------------------------------------------------------------------
    // Public CRUD Methods Called by api/v1/index.php
    // -------------------------------------------------------------------------

    public function listDocuments(array $filters, bool $isGuest): array
    {
        $page = max(1, (int)($filters['page'] ?? 1));
        $limit = max(1, min(100, (int)($filters['limit'] ?? $this->defaultPageSize)));
        $search = trim((string)($filters['search'] ?? ''));
        $type = trim((string)($filters['type'] ?? ''));
        $script = trim((string)($filters['script'] ?? ''));
        $language = trim((string)($filters['language'] ?? ''));
        $statusFilter = trim((string)($filters['status'] ?? ''));

        if ($type !== '') {
            $res = $this->request('GET', 'api/Resources/AdvanceSearch', [
                'title' => $search !== '' ? $search : null,
                'type' => $type,
                'orderBy' => $this->orderBy,
                'pageSize' => $limit,
                'page' => $page
            ]);
        } elseif ($search !== '') {
            $res = $this->request('GET', 'api/Resources/Search', [
                'text' => $search,
                'orderBy' => $this->orderBy,
                'pageSize' => $limit,
                'page' => $page
            ]);
        } else {
            $res = $this->request('GET', 'api/Resources/Browse', [
                'orderBy' => $this->orderBy,
                'pageSize' => $limit,
                'page' => $page
            ]);
        }

        $rawItems = $this->unwrapList($res['body']);
        $mapped = [];
        foreach ($rawItems as $r) {
            if (!is_array($r)) continue;
            $doc = $this->mapResourceToDmr($r, null, null);
            if ($isGuest && $doc['status'] !== 'published') continue;
            if ($type !== '' && strcasecmp($doc['document_type'], $type) !== 0) continue;
            if ($script !== '' && strcasecmp($doc['script_type'], $script) !== 0) continue;
            if ($language !== '' && strcasecmp($doc['language'], $language) !== 0) continue;
            if ($statusFilter !== '' && !$isGuest && $doc['status'] !== $statusFilter) continue;
            $mapped[] = $doc;
        }

        return [
            'data' => $mapped,
            'meta' => [
                'source' => 'scripture_api',
                'page' => $page,
                'limit' => $limit,
                'total_items' => count($mapped),
                'has_more' => count($rawItems) >= $limit
            ]
        ];
    }

    public function searchDocuments(string $q, string $scope, bool $isGuest): array
    {
        if (trim($q) === '') {
            return [];
        }
        $res = $this->request('GET', 'api/Resources/Search', [
            'text' => $q,
            'orderBy' => $this->orderBy,
            'pageSize' => 30,
            'page' => 1
        ]);
        $items = $this->unwrapList($res['body']);
        $results = [];
        foreach ($items as $r) {
            if (!is_array($r)) continue;
            $doc = $this->mapResourceToDmr($r, null, null);
            if ($isGuest && $doc['status'] !== 'published') continue;
            $snippetSource = $doc['abstract'] ?: $doc['notes'] ?: $doc['title'];
            $results[] = [
                'match_type' => 'metadata',
                'document_id' => $doc['id'],
                'document_code' => $doc['document_code'],
                'document_title' => $doc['title'],
                'document_status' => $doc['status'],
                'page_id' => null,
                'original_page_label' => null,
                'snippet' => mb_substr((string)$snippetSource, 0, 160, 'UTF-8')
            ];
        }
        return $results;
    }

    public function getDocument(string $id, bool $isGuest, ?string $focusPageId = null): array
    {
        $res = $this->request('GET', 'api/Resources/' . rawurlencode($id));
        $rawDoc = $res['body'];
        if (!is_array($rawDoc) || (empty($rawDoc['Id']) && empty($rawDoc['id']))) {
            throw new ScriptureApiException('ไม่พบเอกสารที่ระบุใน Scripture API', 404, 'NOT_FOUND');
        }

        // Optional Manuscript metadata (DublinCore-like 144 fields)
        $manuscript = null;
        try {
            $msRes = $this->request('GET', 'api/Resources/Manuscript/' . rawurlencode($id));
            if (is_array($msRes['body'])) {
                $manuscript = $msRes['body'];
            }
        } catch (ScriptureApiException $e) {
            // Gracefully ignore if this resource has no Manuscript metadata record
            $manuscript = null;
        }

        // Fetch pages for this resource
        $rawPages = [];
        try {
            $pagesRes = $this->request('GET', 'api/Pages/Resource/' . rawurlencode($id));
            $rawPages = $this->unwrapList($pagesRes['body']);
        } catch (ScriptureApiException $e) {
            if ($e->httpStatus !== 404) {
                throw $e;
            }
        }

        usort($rawPages, fn($a, $b) => ((float)($a['Order'] ?? 0)) <=> ((float)($b['Order'] ?? 0)));

        // Eager-load contents for small documents (<= 5 pages) or the first/focused page only for speed
        $eagerAll = count($rawPages) <= 5;
        $pages = [];
        foreach ($rawPages as $idx => $rp) {
            if (!is_array($rp)) continue;
            $pid = (string)($rp['Id'] ?? $rp['id'] ?? '');
            if ($isGuest && !empty($rp['Private'])) continue;

            $shouldLoadContents = $eagerAll
                || ($focusPageId !== null && $pid === $focusPageId)
                || ($focusPageId === null && $idx === 0);

            $contents = null;
            if ($shouldLoadContents && $pid !== '') {
                $contents = $this->fetchContentsForPage($pid);
            }
            $pages[] = $this->mapPageToDmr($rp, $contents);
        }

        $doc = $this->mapResourceToDmr($rawDoc, $pages, $manuscript);
        if ($isGuest && $doc['status'] !== 'published') {
            throw new ScriptureApiException('ไม่พบเอกสารที่เผยแพร่', 404, 'NOT_FOUND');
        }

        // Cache counts in overlay for catalog list display
        $this->overlay['documents'][$doc['id']] = array_merge($this->overlay['documents'][$doc['id']] ?? [], [
            'cached_total_pages' => count($pages),
            'cached_approved_pages' => count(array_filter($pages, fn($p) => ($p['status'] ?? '') === 'approved'))
        ]);
        $this->saveOverlay();

        return $doc;
    }

    public function createDocument(array $body, array $auth): array
    {
        $payload = $this->mapDmrToResourcePayload($body, []);
        $res = $this->request('POST', 'api/Resources', [], $payload);
        $created = is_array($res['body']) ? $res['body'] : [];

        $newId = (string)($created['Id'] ?? $created['id'] ?? '');
        if ($newId === '' && is_numeric($res['body'])) {
            $newId = (string)$res['body'];
        }

        // Optional: save Manuscript metadata if supplied
        $manuscript = null;
        if ($newId !== '' && !empty($body['manuscript_meta']) && is_array($body['manuscript_meta'])) {
            $nonEmpty = array_filter($body['manuscript_meta'], fn($v) => $v !== null && trim((string)$v) !== '');
            if (!empty($nonEmpty)) {
                $this->request('POST', 'api/Resources/Manuscript/' . rawurlencode($newId), [], $nonEmpty);
                $manuscript = $nonEmpty;
            }
        }

        if ($newId !== '') {
            $this->overlay['documents'][$newId] = array_merge($this->overlay['documents'][$newId] ?? [], [
                'image_folder' => $body['image_folder'] ?? null,
                'page_count' => isset($body['page_count']) && $body['page_count'] !== '' ? (int)$body['page_count'] : null
            ]);
            $this->saveOverlay();

            if (empty($created['Title'])) {
                return $this->getDocument($newId, false);
            }
        }

        return $this->mapResourceToDmr($created ?: array_merge($payload, ['Id' => $newId]), [], $manuscript);
    }

    public function updateDocument(string $id, array $body, array $auth): array
    {
        $existingRes = $this->request('GET', 'api/Resources/' . rawurlencode($id));
        $existing = is_array($existingRes['body']) ? $existingRes['body'] : ['Id' => (int)$id];

        $payload = $this->mapDmrToResourcePayload($body, $existing);
        $this->request('PUT', 'api/Resources/' . rawurlencode($id), [], $payload);

        // Optional: update Manuscript metadata if provided
        if (!empty($body['manuscript_meta']) && is_array($body['manuscript_meta'])) {
            $nonEmpty = array_filter($body['manuscript_meta'], fn($v) => $v !== null && trim((string)$v) !== '');
            if (!empty($nonEmpty)) {
                $this->request('POST', 'api/Resources/Manuscript/' . rawurlencode($id), [], $nonEmpty);
            }
        }

        if (array_key_exists('image_folder', $body) || array_key_exists('page_count', $body)) {
            $ov = $this->overlay['documents'][$id] ?? [];
            if (array_key_exists('image_folder', $body)) {
                $ov['image_folder'] = $body['image_folder'] ?: null;
            }
            if (array_key_exists('page_count', $body)) {
                $ov['page_count'] = ($body['page_count'] !== '' && $body['page_count'] !== null) ? (int)$body['page_count'] : null;
            }
            $this->overlay['documents'][$id] = $ov;
            $this->saveOverlay();
        }

        return $this->getDocument($id, false);
    }

    public function changeDocumentStatus(string $id, string $newStatus): array
    {
        $existingRes = $this->request('GET', 'api/Resources/' . rawurlencode($id));
        $existing = is_array($existingRes['body']) ? $existingRes['body'] : ['Id' => (int)$id];
        $existing['Private'] = ($newStatus !== 'published');
        $this->request('PUT', 'api/Resources/' . rawurlencode($id), [], $existing);
        return $this->getDocument($id, false);
    }

    public function deleteDocument(string $id): void
    {
        $this->request('DELETE', 'api/Resources/' . rawurlencode($id));
        unset($this->overlay['documents'][$id]);
        $this->saveOverlay();
    }

    // -------------------------------------------------------------------------
    // Pages & Contents CRUD
    // -------------------------------------------------------------------------

    private function fetchContentsForPage(string $pageId): array
    {
        try {
            $cRes = $this->request('GET', 'api/Contents/Page/' . rawurlencode($pageId));
            return $this->unwrapList($cRes['body']);
        } catch (ScriptureApiException $e) {
            if ($e->httpStatus === 404) {
                return [];
            }
            throw $e;
        }
    }

    public function getPage(string $pageId, bool $isGuest): array
    {
        $pRes = $this->request('GET', 'api/Pages/' . rawurlencode($pageId));
        $rawPage = $pRes['body'];
        if (!is_array($rawPage) || (empty($rawPage['Id']) && empty($rawPage['id']))) {
            throw new ScriptureApiException('ไม่พบหน้าปริวรรตที่ระบุ', 404, 'NOT_FOUND');
        }
        if ($isGuest && !empty($rawPage['Private'])) {
            throw new ScriptureApiException('ไม่พบหน้าปริวรรตที่เผยแพร่', 404, 'NOT_FOUND');
        }
        $contents = $this->fetchContentsForPage($pageId);
        return $this->mapPageToDmr($rawPage, $contents);
    }

    public function createPage(string $resourceId, array $body, array $auth): array
    {
        $sp = is_array($body['scripture_page'] ?? null) ? $body['scripture_page'] : [];
        $label = trim((string)($body['original_page_label'] ?? ''));
        $order = isset($body['page_order']) ? (float)$body['page_order'] : 1.0;
        $status = (string)($body['status'] ?? 'in_progress');

        $pagePayload = [
            'ResourceId' => (int)$resourceId,
            'Order' => $order,
            'Section' => $this->nullableString($sp['Section'] ?? null),
            'Number' => $this->nullableString($sp['Number'] ?? $label),
            'Caption' => $this->nullableString($sp['Caption'] ?? null),
            'HeaderLeft' => $this->nullableString($sp['HeaderLeft'] ?? null),
            'HeaderCenter' => $this->nullableString($sp['HeaderCenter'] ?? null),
            'HeaderRight' => $this->nullableString($sp['HeaderRight'] ?? null),
            'FooterLeft' => $this->nullableString($sp['FooterLeft'] ?? null),
            'FooterCenter' => $this->nullableString($sp['FooterCenter'] ?? null),
            'FooterRight' => $this->nullableString($sp['FooterRight'] ?? null),
            'Description' => $this->nullableString($body['translation_notes'] ?? ($sp['Description'] ?? null)),
            'TextFormat' => $this->nullableString($sp['TextFormat'] ?? ($body['font_family_hint'] ?? null)),
            'ImageUrl' => $this->nullableString($body['image_url'] ?? ($sp['ImageUrl'] ?? null)),
            'Private' => ($status !== 'approved')
        ];

        $res = $this->request('POST', 'api/Pages', [], $pagePayload);
        $created = is_array($res['body']) ? $res['body'] : [];
        $pageId = (string)($created['Id'] ?? $created['id'] ?? (is_numeric($res['body']) ? $res['body'] : ''));

        $norm = trim((string)($body['normalized_text'] ?? ''));
        if ($pageId !== '' && $norm !== '') {
            $this->syncPageContents($pageId, $norm, $status !== 'approved');
        }

        if ($pageId !== '') {
            $this->overlay['pages'][$pageId] = [
                'line_guides' => is_array($body['line_guides'] ?? null) ? $body['line_guides'] : [],
                'line_highlights' => is_array($body['line_highlights'] ?? null) ? $body['line_highlights'] : [],
                'footnotes' => is_array($body['footnotes'] ?? null) ? $body['footnotes'] : [],
                'font_family_hint' => (string)($body['font_family_hint'] ?? 'pali-thai-serif'),
                'status' => $status,
                'transcribed_by' => $auth['user'],
                'updated_at' => date('c')
            ];
            $this->appendPageRevision($pageId, null, $norm, $auth['user']);
            return $this->getPage($pageId, false);
        }

        return $this->mapPageToDmr($created ?: $pagePayload, []);
    }

    public function updatePage(string $pageId, array $body, array $auth): array
    {
        $existingRes = $this->request('GET', 'api/Pages/' . rawurlencode($pageId));
        $existing = is_array($existingRes['body']) ? $existingRes['body'] : ['Id' => (int)$pageId];
        $sp = is_array($body['scripture_page'] ?? null) ? $body['scripture_page'] : [];

        $merged = array_merge($existing, [
            'Id' => (int)$pageId,
            'Order' => array_key_exists('page_order', $body) ? (float)$body['page_order'] : ($existing['Order'] ?? 1),
            'Section' => array_key_exists('Section', $sp) ? $this->nullableString($sp['Section']) : ($existing['Section'] ?? null),
            'Number' => array_key_exists('original_page_label', $body) ? $this->nullableString($body['original_page_label']) : ($existing['Number'] ?? null),
            'Caption' => array_key_exists('Caption', $sp) ? $this->nullableString($sp['Caption']) : ($existing['Caption'] ?? null),
            'Description' => array_key_exists('translation_notes', $body) ? $this->nullableString($body['translation_notes']) : ($existing['Description'] ?? null),
            'TextFormat' => array_key_exists('font_family_hint', $body) ? $this->nullableString($body['font_family_hint']) : ($existing['TextFormat'] ?? null),
            'ImageUrl' => array_key_exists('image_url', $body) ? $this->nullableString($body['image_url']) : ($existing['ImageUrl'] ?? null)
        ]);

        $this->request('PUT', 'api/Pages/' . rawurlencode($pageId), [], $merged);

        if (array_key_exists('normalized_text', $body)) {
            $norm = trim((string)$body['normalized_text']);
            $this->syncPageContents($pageId, $norm, !empty($merged['Private']));
            $this->appendPageRevision($pageId, null, $norm, $auth['user']);
        }

        $ov = $this->overlay['pages'][$pageId] ?? [];
        if (array_key_exists('line_guides', $body) && is_array($body['line_guides'])) {
            $ov['line_guides'] = $body['line_guides'];
        }
        if (array_key_exists('line_highlights', $body) && is_array($body['line_highlights'])) {
            $ov['line_highlights'] = $body['line_highlights'];
        }
        if (array_key_exists('footnotes', $body) && is_array($body['footnotes'])) {
            $ov['footnotes'] = $body['footnotes'];
        }
        if (array_key_exists('font_family_hint', $body)) {
            $ov['font_family_hint'] = (string)$body['font_family_hint'];
        }
        if (($ov['status'] ?? '') === 'not_started' && trim((string)($body['normalized_text'] ?? '')) !== '') {
            $ov['status'] = 'in_progress';
        }
        $ov['transcribed_by'] = $auth['user'];
        $ov['updated_at'] = date('c');
        $this->overlay['pages'][$pageId] = $ov;
        $this->saveOverlay();

        return $this->getPage($pageId, false);
    }

    /**
     * Synchronize line-by-line transcription text with Scripture API Contents records for a Page.
     */
    private function syncPageContents(string $pageId, string $normalizedText, bool $isPrivate): void
    {
        $existing = $this->sortContents($this->fetchContentsForPage($pageId));
        $newLines = $normalizedText === '' ? [] : preg_split('/\r?\n/', $normalizedText);
        if (!is_array($newLines)) {
            $newLines = [];
        }

        $existingCount = count($existing);
        $newCount = count($newLines);
        $sharedCount = min($existingCount, $newCount);

        // 1. Update changed lines in place
        for ($i = 0; $i < $sharedCount; $i++) {
            $cur = $existing[$i];
            $cid = (string)($cur['Id'] ?? $cur['id'] ?? '');
            $nextText = (string)$newLines[$i];
            $nextLineOrder = (float)($i + 1);
            if ($cid !== '' && ((string)($cur['Text'] ?? '') !== $nextText || (float)($cur['LineOrder'] ?? 0) !== $nextLineOrder)) {
                $updated = array_merge($cur, [
                    'Id' => (int)$cid,
                    'PageId' => (int)$pageId,
                    'LineOrder' => $nextLineOrder,
                    'Text' => $nextText,
                    'Private' => $isPrivate
                ]);
                $this->request('PUT', 'api/Contents/' . rawurlencode($cid), [], $updated);
            }
        }

        // 2. Create additional lines
        for ($i = $existingCount; $i < $newCount; $i++) {
            $payload = [
                'PageId' => (int)$pageId,
                'SectionOrder' => 1.0,
                'ColumnOrder' => 1.0,
                'LineOrder' => (float)($i + 1),
                'TextOrder' => 1.0,
                'NewParagraph' => ($i === 0),
                'Text' => (string)$newLines[$i],
                'Private' => $isPrivate
            ];
            $this->request('POST', 'api/Contents', [], $payload);
        }

        // 3. Delete removed trailing lines
        for ($i = $newCount; $i < $existingCount; $i++) {
            $cid = (string)($existing[$i]['Id'] ?? $existing[$i]['id'] ?? '');
            if ($cid !== '') {
                $this->request('DELETE', 'api/Contents/' . rawurlencode($cid));
            }
        }
    }

    public function changePageStatus(string $pageId, string $newStatus, string $comment, array $auth): array
    {
        $existingRes = $this->request('GET', 'api/Pages/' . rawurlencode($pageId));
        $existing = is_array($existingRes['body']) ? $existingRes['body'] : ['Id' => (int)$pageId];
        $existing['Private'] = ($newStatus !== 'approved');
        $this->request('PUT', 'api/Pages/' . rawurlencode($pageId), [], $existing);

        $ov = $this->overlay['pages'][$pageId] ?? [];
        $ov['status'] = $newStatus;
        if (in_array($newStatus, ['approved', 'needs_revision'], true)) {
            $ov['reviewed_by'] = $auth['user'];
            $ov['reviewed_at'] = date('c');
            if ($comment !== '') {
                $ov['review_comment'] = $comment;
            }
        }
        $ov['updated_at'] = date('c');
        $this->overlay['pages'][$pageId] = $ov;
        $this->saveOverlay();

        return $this->getPage($pageId, false);
    }

    public function reorderPages(string $resourceId, array $orderedPageIds): void
    {
        foreach (array_values($orderedPageIds) as $idx => $pid) {
            $pidStr = (string)$pid;
            $existingRes = $this->request('GET', 'api/Pages/' . rawurlencode($pidStr));
            if (is_array($existingRes['body'])) {
                $merged = array_merge($existingRes['body'], [
                    'Id' => (int)$pidStr,
                    'ResourceId' => (int)$resourceId,
                    'Order' => (float)($idx + 1)
                ]);
                $this->request('PUT', 'api/Pages/' . rawurlencode($pidStr), [], $merged);
            }
        }
    }

    public function deletePage(string $pageId): void
    {
        // Delete child Contents first so foreign keys don't block Page deletion
        $contents = $this->fetchContentsForPage($pageId);
        foreach ($contents as $c) {
            $cid = (string)($c['Id'] ?? $c['id'] ?? '');
            if ($cid !== '') {
                try {
                    $this->request('DELETE', 'api/Contents/' . rawurlencode($cid));
                } catch (ScriptureApiException $e) {
                    // Continue attempting page deletion
                }
            }
        }
        $this->request('DELETE', 'api/Pages/' . rawurlencode($pageId));
        unset($this->overlay['pages'][$pageId]);
        $this->saveOverlay();
    }
}
