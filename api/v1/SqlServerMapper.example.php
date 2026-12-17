<?php
/**
 * Example SQL Server Data Mapping Layer (PDO_SQLSRV)
 * แสดงแนวทางการ Map คอลัมน์จากฐานข้อมูล SQL Server เดิมเข้ากับ API Contract
 * โดยใช้ Parameterized Queries + NVARCHAR Unicode 100% ตาม REQUIREMENTS.md ข้อ 4.4
 */

declare(strict_types=1);

class SqlServerMapper
{
    private PDO $pdo;

    public function __construct(string $server, string $database, string $user, string $password)
    {
        $dsn = "sqlsrv:Server={$server};Database={$database};Encrypt=yes;TrustServerCertificate=yes";
        $this->pdo = new PDO($dsn, $user, $password, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::SQLSRV_ATTR_ENCODING => PDO::SQLSRV_ENCODING_UTF8,
        ]);
    }

    /**
     * ตัวอย่างการดึงรายการเอกสารพร้อม Pagination (OFFSET / FETCH)
     * ปรับชื่อตาราง/คอลัมน์ฝั่งซ้ายให้ตรงกับฐานข้อมูลเดิม
     */
    public function listDocuments(bool $isGuest, ?string $search, int $page = 1, int $limit = 20): array
    {
        $offset = ($page - 1) * $limit;
        $where = ["deleted_at IS NULL"];
        $params = [];

        if ($isGuest) {
            $where[] = "status = N'published'";
        }
        if ($search !== null && $search !== '') {
            $where[] = "(title LIKE :q1 OR document_code LIKE :q2 OR abstract LIKE :q3)";
            $like = '%' . $search . '%';
            $params[':q1'] = $like;
            $params[':q2'] = $like;
            $params[':q3'] = $like;
        }

        $sql = "
            SELECT id, document_code, title, subtitle, document_type, script_type,
                   language, page_count, provenance, era_or_year, status, updated_at
            FROM dbo.ManuscriptDocuments
            WHERE " . implode(' AND ', $where) . "
            ORDER BY updated_at DESC
            OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY
        ";

        $stmt = $this->pdo->prepare($sql);
        foreach ($params as $k => $v) {
            $stmt->bindValue($k, $v, PDO::PARAM_STR);
        }
        $stmt->bindValue(':offset', $offset, PDO::PARAM_INT);
        $stmt->bindValue(':limit', $limit, PDO::PARAM_INT);
        $stmt->execute();

        return $stmt->fetchAll();
    }

    /**
     * ตัวอย่างการบันทึกหน้าปริวรรตด้วย Unicode (NVARCHAR) เพื่อรองรับพินทุบาลีและอักษรธรรมล้านนา
     */
    public function insertTranscriptionPage(array $data): string
    {
        $sql = "
            INSERT INTO dbo.TranscriptionPages
                (document_id, page_order, original_page_label, diplomatic_text,
                 normalized_text, translation_notes, font_family_hint, status, transcribed_by, created_at, updated_at)
            OUTPUT INSERTED.id
            VALUES
                (:document_id, :page_order, :label, :diplomatic,
                 :normalized, :notes, :font_hint, :status, :actor, SYSDATETIMEOFFSET(), SYSDATETIMEOFFSET())
        ";

        $stmt = $this->pdo->prepare($sql);
        $stmt->execute([
            ':document_id' => $data['document_id'],
            ':page_order'  => (int)$data['page_order'],
            ':label'       => $data['original_page_label'],
            ':diplomatic'  => $data['diplomatic_text'] ?? null,
            ':normalized'  => $data['normalized_text'],
            ':notes'       => $data['translation_notes'] ?? null,
            ':font_hint'   => $data['font_family_hint'] ?? 'sarabun-standard',
            ':status'      => $data['status'] ?? 'in_progress',
            ':actor'       => $data['transcribed_by']
        ]);

        return (string)$stmt->fetchColumn();
    }
}
