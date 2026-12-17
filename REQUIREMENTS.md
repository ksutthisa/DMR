# เอกสารข้อกำหนดความต้องการของระบบ (Software Requirements Specification)

**ชื่อระบบ:** ระบบฐานข้อมูลจัดเก็บและปริวรรตเอกสารตัวเขียน (Manuscript Archive & Transcription System — DMR)  
**เวอร์ชันเอกสาร:** 1.0  
**วันที่จัดทำ:** 2026-12-13  
**เอกสารอ้างอิงตั้งต้น:** [ReadMe.md](ReadMe.md)

---

## 1. บทสรุปและเงื่อนไขโครงการ (Executive Summary & Confirmed Constraints)

ระบบนี้พัฒนาขึ้นเพื่อจัดเก็บ สืบค้น และปริวรรตเอกสารตัวเขียน โดยเชื่อมต่อกับ**ฐานข้อมูล SQL Server ที่มีอยู่เดิม** ผ่านสถาปัตยกรรมแบบแยกส่วน (**API-First / Decoupled Architecture**) แบ่งข้อมูลหลักออกเป็น 2 ส่วน ได้แก่ **InfoCard (ข้อมูลเมทาดาทาของเอกสาร)** และ **หน้าปริวรรต (Transcription Pages)**

### 1.1 เงื่อนไขหลักที่ยืนยันแล้ว (Confirmed Constraints)

| หัวข้อ | เงื่อนไขที่กำหนด | ผลกระทบด้านการออกแบบ |
| :--- | :--- | :--- |
| **ฐานข้อมูลเดิม** | **Microsoft SQL Server** | ใช้ Data Mapping Layer เชื่อมตารางเดิม, ใช้ชนิดข้อมูล `NVARCHAR` และ Parameterized Query เท่านั้น |
| **ภาพต้นฉบับเอกสาร** | **ยังไม่มีในระยะแรก (Phase 1)** เน้น InfoCard และข้อความปริวรรตก่อน | Phase 1 ไม่ต้องมีระบบอัปโหลด/แสดงภาพ แต่โครงสร้าง API และ UI ต้องรองรับการต่อยอดภาพต้นฉบับและ Side-by-Side Viewer ใน Phase 2 โดยไม่ Breaking Change |
| **อักษรและฟอนต์** | **อักษรไทยมาตรฐาน + อักษรโบราณ/บาลี** (UTF-8 / Custom Web Font) | รองรับ Unicode เต็มรูปแบบตั้งแต่ SQL Server → API → Web App พร้อมติดตั้ง Custom Web Font สำหรับอักขระบาลี/อักษรโบราณ และป้องกันปัญหาสระลอย/อักขระเพี้ยน |
| **กลุ่มผู้ใช้งานและการเข้าถึง** | **Public Read + Staff Login (RBAC)** | บุคคลทั่วไปเข้าดูและค้นหาข้อมูลที่เผยแพร่แล้วได้ทันทีโดยไม่ต้อง Login ส่วนการเพิ่ม/แก้ไข/ตรวจทาน/ลบ ต้อง Login และตรวจสอบสิทธิ์ตามบทบาท (`Editor`, `Reviewer`, `Admin`) |

### 1.2 ขอบเขตการพัฒนาตามระยะ (Phased Scope)

- **Phase 1 (MVP — ขอบเขตหลักของเอกสารฉบับนี้):**
  - ระบบ Backend RESTful API เชื่อมต่อ SQL Server เดิมผ่าน Data Mapping Layer
  - หน้าเว็บสำหรับบุคคลทั่วไป (Public Portal): เรียกดู InfoCard, อ่านหน้าปริวรรตพร้อมรองรับ Custom Web Font, ค้นหาจาก Metadata และค้นหาข้อความในหน้าปริวรรต (Full-Text Search)
  - ระบบหลังบ้านสำหรับเจ้าหน้าที่ (Staff Workbench): Login แยกสิทธิ์ (RBAC), จัดการ InfoCard (CRUD + Soft Delete + Publish), จัดการหน้าปริวรรต (CRUD + เรียงลำดับหน้า + ส่งตรวจ/อนุมัติ), จัดการผู้ใช้งาน และบันทึกประวัติการแก้ไข (Audit Trail)
- **Phase 2 (Future Enhancement — เตรียมโครงสร้างรองรับไว้ล่วงหน้า):**
  - ระบบอัปโหลด/เชื่อมโยงไฟล์ภาพต้นฉบับเอกสารตัวเขียน (Thumbnail + High-Res)
  - หน้าจอแสดงผลแบบคู่ขนาน (Side-by-Side Viewer: ภาพต้นฉบับคู่กับข้อความปริวรรต พร้อมเครื่องมือซูม/แพน)

---

## 2. สถาปัตยกรรมระบบ (System Architecture)

ระบบทำงานบนสถาปัตยกรรมแบบ **Decoupled / API-First** โดยแยกส่วนแสดงผล (Frontend), ส่วนประมวลผลและบริการข้อมูล (Backend API), และฐานข้อมูล (SQL Server) ออกจากกันอย่างชัดเจน

```mermaid
flowchart LR
    Public["Public User (Guest)\nดู / ค้นหาข้อมูลเผยแพร่"] --> FE["Frontend Web App\n(Public Portal + Staff Workbench)\nUTF-8 & Custom Web Fonts"]
    Staff["Staff Users\n(Editor / Reviewer / Admin)"] --> FE
    FE -- "HTTPS / REST JSON (UTF-8)\n+ JWT Bearer Token (Staff)" --> API["Backend REST API Layer\n- Auth & RBAC Middleware\n- Validation & Business Rules\n- OpenAPI / Swagger Docs"]
    API --> Mapper["Data Mapping & Repository Layer\n(Adapter ระหว่าง JSON API กับตารางเดิม)"]
    Mapper -- "Parameterized Queries\n(Unicode / NVARCHAR)" --> DB[("Existing SQL Server Database\nInfoCard, Transcription Pages,\nUsers, Audit Logs")]
```

### กฎข้อบังคับด้านสถาปัตยกรรม (Architectural Rules)
1. **Strict API-First:** Frontend ห้ามเชื่อมต่อฐานข้อมูล SQL Server โดยตรง การอ่าน เขียน แก้ไข ลบ และค้นหาทั้งหมดต้องผ่าน Backend REST API เท่านั้น
2. **Database Protection (Data Mapping Layer):** Backend ต้องมีชั้น Repository / Data Mapper เพื่อแปลงชื่อตารางและคอลัมน์จากฐานข้อมูล SQL Server เดิมให้เป็น JSON Contract มาตรฐานของ API เพื่อไม่ให้โครงสร้างฐานข้อมูลเดิมได้รับผลกระทบ
3. **Public vs. Staff Isolation:** ข้อมูลที่มีสถานะเป็น `draft`, `needs_revision`, `archived` หรือถูก `Soft Delete` ต้องถูกกรองออกที่ฝั่ง Backend API เสมอเมื่อคำขอมาจากผู้ใช้ทั่วไป (Guest)

---

## 3. บทบาทผู้ใช้งาน สิทธิ์การเข้าถึง และกระบวนการทำงาน (Roles, RBAC & Workflow)

### 3.1 บทบาทผู้ใช้งาน (User Roles)

| บทบาท | คำอธิบาย | การยืนยันตัวตน |
| :--- | :--- | :--- |
| **Public / Guest** | บุคคลทั่วไป นักวิจัย นักเรียน นักศึกษา ที่เข้ามาสืบค้นและอ่านเอกสาร | ไม่ต้อง Login |
| **Editor (ผู้ปริวรรต)** | เจ้าหน้าที่ผู้บันทึกข้อมูล InfoCard และพิมพ์/แก้ไขข้อความปริวรรต | ต้อง Login (JWT) |
| **Reviewer (ผู้ตรวจทาน)** | ผู้เชี่ยวชาญที่ตรวจสอบความถูกต้องของข้อมูลและอนุมัติหน้าปริวรรต/การเผยแพร่ | ต้อง Login (JWT) |
| **Admin (ผู้ดูแลระบบ)** | ผู้ดูแลระบบที่มีสิทธิ์สูงสุด จัดการบัญชีผู้ใช้ กู้คืน/ลบข้อมูลถาวร และตรวจสอบ Audit Log | ต้อง Login (JWT) |

### 3.2 ตารางสิทธิ์การเข้าถึง (Permission Matrix)

| ความสามารถ / ทรัพยากร | Public (Guest) | Editor | Reviewer | Admin |
| :--- | :---: | :---: | :---: | :---: |
| ดูรายการ / รายละเอียด InfoCard (`published`) | ✅ | ✅ | ✅ | ✅ |
| ดูรายการ / รายละเอียด InfoCard (`draft` / `archived`) | ❌ | ✅ | ✅ | ✅ |
| ค้นหา Metadata และ Full-Text Search (เฉพาะข้อมูลเผยแพร่) | ✅ | ✅ | ✅ | ✅ |
| ค้นหาข้อมูลทั้งหมดรวมร่าง (Internal Search) | ❌ | ✅ | ✅ | ✅ |
| อ่านหน้าปริวรรต (`approved` ภายใต้เอกสาร `published`) | ✅ | ✅ | ✅ | ✅ |
| สร้าง / แก้ไข InfoCard | ❌ | ✅ | ✅ | ✅ |
| เผยแพร่ / ยกเลิกเผยแพร่ InfoCard (`publish` / `unpublish`) | ❌ | ❌ | ✅ | ✅ |
| ลบ InfoCard แบบ Soft Delete | ❌ | ❌ | ✅ | ✅ |
| เพิ่ม / แก้ไข / เรียงลำดับหน้าปริวรรต | ❌ | ✅ | ✅ | ✅ |
| ส่งหน้าปริวรรตเข้าคิวรอตรวจ (`pending_review`) | ❌ | ✅ | ✅ | ✅ |
| ตรวจทาน อนุมัติ (`approved`) หรือส่งกลับแก้ไข (`needs_revision`) | ❌ | ❌ | ✅ | ✅ |
| ลบหน้าปริวรรตแบบ Soft Delete | ❌ | ✅ (เฉพาะร่าง) | ✅ | ✅ |
| กู้คืนข้อมูลที่ Soft Delete / ลบข้อมูลถาวร (Hard Delete) | ❌ | ❌ | ❌ | ✅ |
| จัดการผู้ใช้งาน บทบาท และข้อมูล Master Data | ❌ | ❌ | ❌ | ✅ |
| เรียกดูประวัติการแก้ไข (Audit Trail) | ❌ | เฉพาะของตน | ✅ | ✅ |

### 3.3 กระบวนการสถานะข้อมูล (Status Workflows)

#### สถานะของหน้าปริวรรต (Transcription Page Workflow)
```mermaid
stateDiagram-v2
    [*] --> not_started : สร้างโครงหน้า
    not_started --> in_progress : Editor เริ่มปริวรรต
    [*] --> in_progress : Editor เพิ่มหน้าพร้อมข้อความ
    in_progress --> pending_review : Editor ส่งตรวจทาน
    pending_review --> approved : Reviewer อนุมัติ
    pending_review --> needs_revision : Reviewer ส่งกลับแก้ไข (ระบุหมายเหตุ)
    needs_revision --> in_progress : Editor แก้ไขตามคำแนะนำ
    needs_revision --> pending_review : Editor ส่งตรวจใหม่
    approved --> in_progress : Reviewer/Admin เปิดแก้ไขใหม่
```

#### สถานะของ InfoCard (Document Workflow)
- `draft`: ฉบับร่าง (บุคคลทั่วไปมองไม่เห็น)
- `published`: เผยแพร่สู่สาธารณะ (บุคคลทั่วไปมองเห็น InfoCard และหน้าปริวรรตที่มีสถานะ `approved`)
- `archived`: จัดเก็บถาวร/งดเผยแพร่ชั่วคราว (บุคคลทั่วไปมองไม่เห็น)

---

## 4. ขอบเขตและแบบจำลองข้อมูล (Data Model & SQL Server Guidelines)

### 4.1 ความสัมพันธ์ของข้อมูลหลัก (Entity Relationship)

```mermaid
erDiagram
    DOCUMENTS ||--o{ TRANSCRIPTION_PAGES : "has many (1:N)"
    TRANSCRIPTION_PAGES ||--o{ PAGE_REVISIONS : "tracks history (1:N)"
    USERS ||--o{ DOCUMENTS : "creates / updates"
    USERS ||--o{ TRANSCRIPTION_PAGES : "transcribes / reviews"
    USERS ||--o{ AUDIT_LOGS : "performs actions"

    DOCUMENTS {
        string id PK
        string document_code UK
        nvarchar title
        nvarchar subtitle
        string document_type
        string script_type
        string language
        int page_count
        string status
        datetime2 deleted_at
    }

    TRANSCRIPTION_PAGES {
        string id PK
        string document_id FK
        int page_order
        nvarchar original_page_label
        nvarchar diplomatic_text
        nvarchar normalized_text
        nvarchar translation_notes
        string font_family_hint
        string image_url "Nullable - Phase 2"
        string status
        datetime2 deleted_at
    }

    PAGE_REVISIONS {
        string id PK
        string page_id FK
        int version_number
        nvarchar normalized_text_snapshot
        string changed_by FK
        datetime2 changed_at
    }

    USERS {
        string id PK
        string username UK
        string email UK
        string password_hash
        string role
        bit is_active
    }

    AUDIT_LOGS {
        string id PK
        string actor_id FK
        string entity_type
        string entity_id
        string action
        nvarchar diff_json
        datetime2 created_at
    }
```

### 4.2 พจนานุกรมข้อมูล: InfoCard (Document Metadata)

> [!NOTE]
> ชื่อฟิลด์ด้านล่างคือ **API Contract มาตรฐาน** ส่วนชื่อตารางและคอลัมน์จริงใน SQL Server จะถูกเชื่อมผ่านชั้น **Data Mapping Layer** เพื่อให้เข้ากับฐานข้อมูลเดิมที่มีอยู่แล้ว

| API Field | ประเภท (JSON) | SQL Server Type (แนะนำ) | จำเป็น | คำอธิบาย / เงื่อนไข |
| :--- | :--- | :--- | :---: | :--- |
| `id` | `string` / `integer` | `INT` / `BIGINT` / `UNIQUEIDENTIFIER` | Auto | รหัสหลักของเอกสาร (PK ตามฐานข้อมูลเดิม) |
| `document_code` | `string` | `NVARCHAR(100)` | ✅ | รหัสเอกสาร / Call Number (Unique) |
| `title` | `string` | `NVARCHAR(500)` | ✅ | ชื่อเรื่องหลัก (รองรับอักษรไทย/บาลี/โบราณ) |
| `subtitle` | `string \| null` | `NVARCHAR(500)` | ❌ | ชื่อเรื่องรอง หรือชื่อเรียกอื่น |
| `document_type` | `string` | `NVARCHAR(100)` | ✅ | ประเภทเอกสาร (เช่น สมุดไทย, ใบลาน, กระดาษข่อย) |
| `script_type` | `string` | `NVARCHAR(100)` | ✅ | อักษรที่ใช้ในต้นฉบับ (เช่น ไทย, ขอม, ธรรมล้านนา, ธรรมอีสาน) |
| `language` | `string` | `NVARCHAR(100)` | ✅ | ภาษาในเอกสาร (เช่น ไทย, บาลี, บาลี-ไทย, ล้านนา) |
| `page_count` | `integer \| null` | `INT` | ❌ | จำนวนหน้า / จำนวนผูก / จำนวนลาน ตามต้นฉบับ |
| `provenance` | `string \| null` | `NVARCHAR(500)` | ❌ | แหล่งที่พบ / สถานที่เก็บรักษา / ผู้ครอบครอง |
| `era_or_year` | `string \| null` | `NVARCHAR(150)` | ❌ | ยุคสมัย / พ.ศ. / จ.ศ. ที่จาร (เก็บเป็นข้อความเพื่อรองรับช่วงปี) |
| `physical_condition` | `string \| null` | `NVARCHAR(500)` | ❌ | สภาพความสมบูรณ์ของเอกสาร (เช่น สมบูรณ์, ชำรุดบางส่วน) |
| `category` | `string \| null` | `NVARCHAR(200)` | ❌ | หมวดหมู่ / หัวเรื่องหลัก |
| `keywords` | `string[]` | `NVARCHAR(MAX)` (JSON หรือตาราง Tag) | ❌ | คำสำคัญสำหรับสืบค้น |
| `abstract` | `string \| null` | `NVARCHAR(MAX)` | ❌ | บทคัดย่อ / คำอธิบายภาพรวม |
| `notes` | `string \| null` | `NVARCHAR(MAX)` | ❌ | หมายเหตุทางบรรณานุกรมเพิ่มเติม |
| `status` | `string` | `VARCHAR(30)` | ✅ | `draft`, `published`, `archived` (ค่าเริ่มต้น `draft`) |
| `created_by` / `updated_by` | `string` | `NVARCHAR(100)` / FK | Auto | ผู้สร้างและผู้แก้ไขล่าสุด |
| `created_at` / `updated_at` | `string` (ISO 8601) | `DATETIME2` | Auto | วันเวลาที่สร้างและแก้ไขล่าสุด |
| `deleted_at` | `string \| null` | `DATETIME2` | Auto | วันที่ลบแบบ Soft Delete (`NULL` = ปกติ) |

### 4.3 พจนานุกรมข้อมูล: หน้าปริวรรต (Transcription Pages)

| API Field | ประเภท (JSON) | SQL Server Type (แนะนำ) | จำเป็น | คำอธิบาย / เงื่อนไข |
| :--- | :--- | :--- | :---: | :--- |
| `id` | `string` / `integer` | `INT` / `BIGINT` / `UNIQUEIDENTIFIER` | Auto | รหัสหน้าปริวรรต (PK) |
| `document_id` | `string` / `integer` | FK → Documents | ✅ | รหัสเอกสารอ้างอิง (1-to-Many) |
| `page_order` | `integer` | `INT` | ✅ | ลำดับหน้าสำหรับการเรียงแสดงผล (`>= 1`) |
| `original_page_label` | `string` | `NVARCHAR(100)` | ✅ | เลขหน้า/ป้ายกำกับต้นฉบับ (เช่น "หน้าต้น 1", "ผูก 1 ลาน 2 หน้าหลัง") |
| `diplomatic_text` | `string \| null` | `NVARCHAR(MAX)` | ❌ | ข้อความถอดอักษรตามรูปเดิม (รองรับอักษรโบราณ/บาลี) |
| `normalized_text` | `string` | `NVARCHAR(MAX)` | ✅ | ข้อความปริวรรตเป็นอักษรปัจจุบัน (ใช้เป็นข้อความหลักในการอ่านและค้นหา) |
| `translation_notes` | `string \| null` | `NVARCHAR(MAX)` | ❌ | คำแปล คำอธิบายศัพท์ หรือเชิงอรรถ |
| `font_family_hint` | `string \| null` | `VARCHAR(100)` | ❌ | รหัสฟอนต์แนะนำสำหรับแสดงผลหน้านี้ (เช่น `sarabun`, `lanna-alif`, `khom-pali`) |
| `image_url` | `string \| null` | `NVARCHAR(1000)` | ❌ | *(Reserved สำหรับ Phase 2)* URL/Path ของภาพต้นฉบับ (Phase 1 เป็น `null`) |
| `status` | `string` | `VARCHAR(30)` | ✅ | `not_started`, `in_progress`, `pending_review`, `needs_revision`, `approved` |
| `review_comment` | `string \| null` | `NVARCHAR(MAX)` | ❌ | ความเห็นจากผู้ตรวจทานเมื่อส่งกลับแก้ไข |
| `transcribed_by` | `string \| null` | FK → Users | Auto | ผู้ปริวรรต |
| `reviewed_by` | `string \| null` | FK → Users | Auto | ผู้ตรวจทาน |
| `reviewed_at` | `string \| null` | `DATETIME2` | Auto | วันเวลาที่ตรวจทานล่าสุด |
| `created_at` / `updated_at` | `string` (ISO 8601) | `DATETIME2` | Auto | วันเวลาที่สร้างและแก้ไขล่าสุด |
| `deleted_at` | `string \| null` | `DATETIME2` | Auto | วันที่ลบแบบ Soft Delete |

### 4.4 ข้อกำหนดเฉพาะสำหรับ SQL Server
1. **Unicode & Collation:**
   - คอลัมน์ข้อความภาษาไทย บาลี และอักษรโบราณทั้งหมดต้องใช้ชนิด `NVARCHAR` / `NVARCHAR(MAX)` (ห้ามใช้ `VARCHAR` สำหรับเนื้อหาเอกสารและปริวรรต)
   - แนะนำใช้ Collation ที่รองรับ Supplementary Characters (`_SC`) เช่น `Thai_100_CI_AS_SC_UTF8` (SQL Server 2019+) หรือ `Thai_100_CI_AS_SC`
   - ทุกคำสั่ง SQL ที่รับค่าจาก API ต้องส่งผ่าน **Parameterized Query** ที่มีชนิดพารามิเตอร์เป็น Unicode (`NVARCHAR`) เท่านั้น เพื่อป้องกันทั้ง SQL Injection และปัญหาตัวอักษรกลายเป็น `???`
2. **Pagination:** ใช้คำสั่งมาตรฐานของ SQL Server (`ORDER BY ... OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY`)
3. **Full-Text Search:** แนะนำให้เปิดใช้งาน **SQL Server Full-Text Search** (สร้าง Full-Text Catalog & Index บนคอลัมน์ `title`, `abstract`, `keywords`, `normalized_text`, `diplomatic_text`, `translation_notes`) พร้อม fallback query กรณีคำค้นสั้นหรือมีอักขระพิเศษ
4. **Concurrency Control:** ใช้ `updated_at` หรือ `ROWVERSION` ตรวจสอบการแก้ไขชนกัน (Optimistic Concurrency) เมื่อ Editor/Reviewer หลายคนเปิดแก้หน้าเดียวกันพร้อมกัน

---

## 5. ความต้องการเชิงหน้าที่ (Functional Requirements)

### 5.1 ระบบสำหรับบุคคลทั่วไป (Public Portal — ไม่ต้อง Login)

#### FR-01: เรียกดูรายการเอกสาร (Public Document List View)
- **รายละเอียด:** แสดงรายการเอกสารที่มีสถานะ `published` (และไม่ถูก Soft Delete) พร้อมข้อมูลสรุปจาก InfoCard (รหัสเอกสาร, ชื่อเรื่อง, ประเภท, อักษร, ภาษา, จำนวนหน้าที่เผยแพร่แล้ว)
- **Acceptance Criteria:**
  - รองรับการแบ่งหน้า (Pagination) และการเรียงลำดับ (เช่น ล่าสุด, ชื่อเรื่อง ก-ฮ, รหัสเอกสาร)
  - ไม่แสดงเอกสารสถานะ `draft`, `archived` หรือที่ถูก Soft Delete

#### FR-02: ดูรายละเอียดเอกสาร (Public InfoCard Detail View)
- **รายละเอียด:** แสดงข้อมูล Metadata ของ InfoCard ครบถ้วนในรูปแบบการ์ด/ตารางรายละเอียด พร้อมสารบัญรายการหน้าปริวรรตที่มีสถานะ `approved` เรียงตาม `page_order`
- **Acceptance Criteria:**
  - หากเรียกดูเอกสารที่ไม่ได้เผยแพร่ด้วย URL หรือ ID โดยตรงโดยไม่ Login ระบบต้องตอบกลับ `404 Not Found`
  - แสดงลิงก์เข้าสู่หน้าอ่านปริวรรตของแต่ละหน้าได้ทันที

#### FR-03: อ่านหน้าปริวรรตพร้อมรองรับอักษรโบราณ/บาลี (Public Transcription Reader)
- **รายละเอียด:** แสดงเนื้อหาข้อความปริวรรต (`normalized_text`), ข้อความถอดอักษรตามรูปเดิม (`diplomatic_text` หากมี), และคำแปล/เชิงอรรถ (`translation_notes`)
- **Acceptance Criteria:**
  - มีแถบเครื่องมือสำหรับผู้อ่าน: ปรับขนาดตัวอักษร, สลับฟอนต์แสดงผล (ฟอนต์ไทยมาตรฐาน / Custom Web Font สำหรับบาลีและอักษรโบราณ), และสลับเปิด-ปิดการแสดง `diplomatic_text` / `translation_notes`
  - มีปุ่มนำทาง "หน้าก่อนหน้า / หน้าถัดไป" และ Dropdown เลือกข้ามไปยังหน้าที่ต้องการตาม `original_page_label`
  - สระ วรรณยุกต์ และเครื่องหมายพินทุ/นิคหิตของบาลีและอักษรโบราณแสดงผลได้ถูกต้อง ไม่ลอยหรือซ้อนทับผิดรูป

#### FR-04: ค้นหาและกรองจาก Metadata (Metadata Search & Filter)
- **รายละเอียด:** ค้นหาเอกสารจากชื่อเรื่อง รหัสเอกสาร คำสำคัญ บทคัดย่อ และกรองหลายเงื่อนไขพร้อมกัน (Multi-facet Filter) ตามประเภทเอกสาร, อักษร, ภาษา, หมวดหมู่
- **Acceptance Criteria:**
  - ผู้ใช้สามารถผสมเงื่อนไขการค้นหาคำร่วมกับตัวกรองหลายตัวพร้อมกันได้
  - URL สะท้อนค่าพารามิเตอร์ค้นหา (Query Params) เพื่อให้แชร์ลิงก์ผลลัพธ์การค้นหาได้

#### FR-05: ค้นหาข้อความในหน้าปริวรรต (Full-Text Search)
- **รายละเอียด:** ค้นหาคำหรือวลีที่ปรากฏภายในเนื้อหาปริวรรต (`normalized_text`, `diplomatic_text`, `translation_notes`)
- **Acceptance Criteria:**
  - ผลลัพธ์แสดงชื่อเอกสาร, รหัสเอกสาร, เลขหน้าต้นฉบับ (`original_page_label`), และข้อความตัวอย่างรอบคำที่พบ (Snippet) พร้อมเน้นคำค้น (Highlight)
  - คลิกที่ผลลัพธ์แล้วนำทางไปยังหน้าปริวรรตหน้านั้นได้ทันที
  - ผู้ใช้ทั่วไปเห็นเฉพาะผลลัพธ์จากหน้าที่ `approved` ภายใต้เอกสารที่ `published`

---

### 5.2 การจัดการ InfoCard (Metadata Management — Staff Only)

#### FR-06: สร้าง InfoCard ใหม่ (Create InfoCard)
- **สิทธิ์:** `Editor`, `Reviewer`, `Admin`
- **รายละเอียด:** ฟอร์มกรอกข้อมูล Metadata พร้อม Dropdown ดึงค่ามาตรฐาน (ประเภทเอกสาร, อักษร, ภาษา, หมวดหมู่) จาก API
- **Acceptance Criteria:**
  - ตรวจสอบข้อมูลบังคับ (Validation) ทั้งฝั่ง Frontend และ Backend API ก่อนบันทึก
  - ตรวจสอบไม่ให้ `document_code` ซ้ำกัน (หากซ้ำตอบ `409 Conflict` หรือ `422 Unprocessable Entity` พร้อมข้อความระบุชัดเจน)
  - บันทึกสถานะเริ่มต้นเป็น `draft` และบันทึก `created_by`, `created_at` อัตโนมัติ

#### FR-07: แก้ไข InfoCard (Edit InfoCard)
- **สิทธิ์:** `Editor`, `Reviewer`, `Admin`
- **รายละเอียด:** ดึงข้อมูล InfoCard เดิมจาก API มาแสดงในฟอร์ม แก้ไข และส่งอัปเดตผ่าน API
- **Acceptance Criteria:**
  - ตรวจสอบการแก้ไขชนกัน (Concurrency Check) หากมีการเปลี่ยนแปลงระหว่างเปิดฟอร์ม ให้แจ้งเตือนผู้ใช้ก่อนทับข้อมูล
  - บันทึกข้อมูลการเปลี่ยนแปลงลง Audit Trail

#### FR-08: จัดการสถานะการเผยแพร่ (Publish / Unpublish / Archive)
- **สิทธิ์:** `Reviewer`, `Admin`
- **รายละเอียด:** เปลี่ยนสถานะ InfoCard ระหว่าง `draft`, `published`, และ `archived`
- **Acceptance Criteria:**
  - `Editor` ไม่สามารถกดเผยแพร่เอกสารเองได้ (API ต้องปฏิเสธด้วย `403 Forbidden`)
  - เมื่อเปลี่ยนเป็น `published` ข้อมูลจะปรากฏบน Public Portal ทันที

#### FR-09: ลบและกู้คืน InfoCard (Soft Delete / Restore / Hard Delete)
- **สิทธิ์:** Soft Delete (`Reviewer`, `Admin`), Restore & Hard Delete (`Admin` เท่านั้น)
- **Acceptance Criteria:**
  - การลบมาตรฐานต้องเป็น **Soft Delete** (`deleted_at = NOW()`) และซ่อนเอกสารพร้อมหน้าปริวรรตที่ผูกอยู่จากการแสดงผลปกติทันที
  - `Admin` สามารถดูรายการถังขยะ (Deleted Items) เพื่อกู้คืน (`Restore`) หรือลบถาวร (`Hard Delete`) พร้อมยืนยันซ้ำ (Confirmation Dialog)

---

### 5.3 การจัดการหน้าปริวรรต (Transcription Management — Staff Only)

#### FR-10: เพิ่มและแก้ไขหน้าปริวรรต (Create & Edit Transcription Page)
- **สิทธิ์:** `Editor`, `Reviewer`, `Admin`
- **รายละเอียด:** หน้าจอ Editor สำหรับพิมพ์และแก้ไขข้อความปริวรรต (`normalized_text`, `diplomatic_text`, `translation_notes`), ระบุเลขหน้าต้นฉบับ (`original_page_label`), และเลือกฟอนต์แนะนำ (`font_family_hint`)
- **Acceptance Criteria:**
  - ช่องกรอกข้อความแสดงผลด้วย Custom Web Font ที่เลือกแบบ Real-time
  - รองรับการวางข้อความ Unicode (Copy & Paste) โดยรักษาโครงสร้าง Normalization (`NFC`) ไม่ตัดทอนอักขระพิเศษ
  - มีระบบเตือนก่อนออกจากหน้าหากยังไม่ได้บันทึก (Unsaved Changes Warning)
  - ทุกครั้งที่บันทึกการแก้ไขที่มีการเปลี่ยนแปลงข้อความ ระบบบันทึก Snapshot ลงตาราง `PAGE_REVISIONS`

#### FR-11: จัดเรียงลำดับหน้าปริวรรต (Reorder Pages)
- **สิทธิ์:** `Editor`, `Reviewer`, `Admin`
- **รายละเอียด:** ปรับเปลี่ยนลำดับ `page_order` ของหน้าปริวรรตภายในเอกสารเดียวกัน (เช่น ลากวาง หรือระบุหมายเลขลำดับ)
- **Acceptance Criteria:**
  - การอัปเดตลำดับหน้าต้องทำภายใน SQL Server Transaction เดียวกัน เพื่อไม่ให้ลำดับหน้าซ้ำหรือขาดหาย

#### FR-12: กระบวนการส่งตรวจและตรวจทาน (Review & Approval Workflow)
- **สิทธิ์:** ส่งตรวจ (`Editor`), ตรวจทาน/อนุมัติ/ส่งกลับ (`Reviewer`, `Admin`)
- **รายละเอียด:**
  - `Editor` กดส่งหน้าปริวรรตที่ทำเสร็จแล้วเป็น `pending_review`
  - `Reviewer` มีหน้าจอคิวรอตรวจ (Review Queue) สามารถอ่านเนื้อหา เปรียบเทียบกับเวอร์ชันก่อนหน้า และกด `Approve` (`approved`) หรือ `Request Revision` (`needs_revision`) พร้อมระบุ `review_comment`
- **Acceptance Criteria:**
  - หากกด `needs_revision` ระบบบังคับให้กรอก `review_comment`
  - บันทึก `reviewed_by` และ `reviewed_at` อัตโนมัติทุกครั้งที่มีการตัดสินใจ

#### FR-13: ลบหน้าปริวรรต (Delete Page)
- **สิทธิ์:** `Editor` (เฉพาะสถานะ `not_started`, `in_progress`, `needs_revision`), `Reviewer`, `Admin`
- **Acceptance Criteria:** ลบแบบ Soft Delete ผ่าน API และบันทึกใน Audit Trail

#### FR-14: ความพร้อมรองรับภาพต้นฉบับในระยะถัดไป (Phase 2 Extensibility)
- **รายละเอียด:** แม้ Phase 1 จะยังไม่มีไฟล์ภาพต้นฉบับ แต่ Data Schema, API Response (`image_url: null`) และ Layout ของหน้าอ่าน/หน้าแก้ไขปริวรรต ต้องออกแบบเป็น Modular Component เพื่อให้เพิ่มแผงแสดงภาพต้นฉบับแบบ Side-by-Side (ซูม/แพน) ใน Phase 2 ได้ทันทีโดยไม่ต้องรื้อระบบเดิม

---

### 5.4 การยืนยันตัวตน ผู้ใช้งาน และประวัติการแก้ไข (Auth, Users & Audit)

#### FR-15: การยืนยันตัวตน (Authentication)
- **รายละเอียด:** ระบบ Login ด้วย `username`/`email` และ `password` สำหรับเจ้าหน้าที่ ออก Token แบบ **JWT (Access Token + Refresh Token)**
- **Acceptance Criteria:**
  - รหัสผ่านต้องเก็บแบบ Hash ที่ปลอดภัย (เช่น `bcrypt` หรือ `Argon2`) ห้ามเก็บ Plaintext
  - Access Token มีอายุสั้น (เช่น 15–60 นาที) และรองรับการต่ออายุผ่าน Refresh Token รวมถึงการ Logout เพื่อเพิกถอน Token

#### FR-16: การจัดการผู้ใช้งานและสิทธิ์ (User & Role Management)
- **สิทธิ์:** `Admin` เท่านั้น
- **รายละเอียด:** สร้าง แก้ไข ปิดการใช้งานบัญชี (Deactivate) รีเซ็ตรหัสผ่าน และกำหนดบทบาท (`editor`, `reviewer`, `admin`)

#### FR-17: ประวัติการแก้ไขและเวอร์ชันข้อความ (Audit Trail & Revision History)
- **รายละเอียด:** บันทึกทุกเหตุการณ์สำคัญ (Create, Update, Status Change, Publish, Delete, Restore, Login Failed) และเก็บเวอร์ชันก่อนหน้าของข้อความปริวรรต
- **Acceptance Criteria:** `Reviewer` และ `Admin` สามารถดูประวัติการแก้ไขของแต่ละเอกสาร/แต่ละหน้า และเปรียบเทียบข้อความปริวรรตระหว่างเวอร์ชันได้

---

## 6. ข้อกำหนดด้าน API (RESTful API Specification)

### 6.1 มาตรฐานทั่วไป
- **Base URL:** `/api/v1`
- **Protocol & Encoding:** HTTPS เท่านั้น (ใน Production), `Content-Type: application/json; charset=utf-8`
- **Authentication:** `Authorization: Bearer <JWT_ACCESS_TOKEN>` (ไม่ต้องส่งสำหรับ Public Read Endpoints)
- **API Documentation:** จัดทำเอกสารอัตโนมัติตามมาตรฐาน **OpenAPI 3.0 (Swagger UI)** ที่ `/api/docs` (จำกัดการเข้าถึงหรือเปิดเฉพาะสภาพแวดล้อมที่กำหนด)

### 6.2 รายการ Endpoints หลัก

#### กลุ่มที่ 1: การยืนยันตัวตน (Authentication)
| Method | Endpoint | สิทธิ์ | หน้าที่ |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/auth/login` | Public | เข้าสู่ระบบ รับ Access/Refresh Token |
| `POST` | `/api/v1/auth/refresh` | Public (Refresh Token) | ขอ Access Token ใหม่ |
| `POST` | `/api/v1/auth/logout` | Authenticated | ออกจากระบบและเพิกถอน Refresh Token |
| `GET` | `/api/v1/auth/me` | Authenticated | ดึงข้อมูลโปรไฟล์และสิทธิ์ของผู้ใช้ปัจจุบัน |

#### กลุ่มที่ 2: InfoCard (Documents)
| Method | Endpoint | สิทธิ์ | หน้าที่ |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/documents` | Public / Staff | ดึงรายการเอกสาร (รองรับ `?search=`, `?type=`, `?script=`, `?language=`, `?category=`, `?status=`, `?sort=`, `?page=`, `?limit=`) *(Guest เห็นเฉพาะ `published`)* |
| `GET` | `/api/v1/documents/{id}` | Public / Staff | ดึงรายละเอียด InfoCard และสรุปหน้าปริวรรต *(Guest เห็นเฉพาะ `published`)* |
| `POST` | `/api/v1/documents` | Editor, Reviewer, Admin | สร้าง InfoCard ใหม่ |
| `PUT` / `PATCH` | `/api/v1/documents/{id}` | Editor, Reviewer, Admin | แก้ไขข้อมูล InfoCard |
| `PATCH` | `/api/v1/documents/{id}/status` | Reviewer, Admin | เปลี่ยนสถานะ (`draft` / `published` / `archived`) |
| `DELETE` | `/api/v1/documents/{id}` | Reviewer, Admin | ลบ InfoCard (Soft Delete) |
| `POST` | `/api/v1/documents/{id}/restore` | Admin | กู้คืน InfoCard ที่ถูก Soft Delete |
| `DELETE` | `/api/v1/documents/{id}/permanent` | Admin | ลบ InfoCard ถาวร (Hard Delete) |

#### กลุ่มที่ 3: หน้าปริวรรต (Transcription Pages)
| Method | Endpoint | สิทธิ์ | หน้าที่ |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/documents/{id}/pages` | Public / Staff | ดึงรายการหน้าปริวรรตของเอกสารเรียงตาม `page_order` *(Guest เห็นเฉพาะ `approved`)* |
| `GET` | `/api/v1/pages/{pageId}` | Public / Staff | ดึงรายละเอียดหน้าปริวรรตเฉพาะหน้า *(Guest เห็นเฉพาะ `approved` ในเอกสาร `published`)* |
| `POST` | `/api/v1/documents/{id}/pages` | Editor, Reviewer, Admin | เพิ่มหน้าปริวรรตใหม่เข้าเอกสาร |
| `PUT` / `PATCH` | `/api/v1/pages/{pageId}` | Editor, Reviewer, Admin | แก้ไขเนื้อหา เลขหน้าต้นฉบับ หรือฟอนต์แนะนำ |
| `PUT` | `/api/v1/documents/{id}/pages/reorder` | Editor, Reviewer, Admin | จัดเรียงลำดับ `page_order` ใหม่ทั้งชุดใน Transaction เดียว |
| `PATCH` | `/api/v1/pages/{pageId}/status` | Editor (`pending_review`), Reviewer/Admin (`approved`, `needs_revision`, `in_progress`) | อัปเดตสถานะการตรวจทานพร้อม `review_comment` |
| `GET` | `/api/v1/pages/{pageId}/revisions` | Editor, Reviewer, Admin | ดูประวัติเวอร์ชันย้อนหลังของข้อความปริวรรต |
| `DELETE` | `/api/v1/pages/{pageId}` | Editor (Draft), Reviewer, Admin | ลบหน้าปริวรรต (Soft Delete) |

#### กลุ่มที่ 4: การสืบค้นและข้อมูลอ้างอิง (Search & Master Data)
| Method | Endpoint | สิทธิ์ | หน้าที่ |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/search` | Public / Staff | ค้นหาครอบคลุมทั้ง Metadata และ Full-Text ในหน้าปริวรรต (`?q=`, `?scope=all\|metadata\|transcription`, `?type=`, `?script=`, `?page=`, `?limit=`) |
| `GET` | `/api/v1/metadata/options` | Public | ดึงตัวเลือกมาตรฐานสำหรับ Dropdown/Filter (ประเภทเอกสาร, อักษร, ภาษา, หมวดหมู่, รายการฟอนต์ที่รองรับ) |

#### กลุ่มที่ 5: การจัดการระบบ (Admin)
| Method | Endpoint | สิทธิ์ | หน้าที่ |
| :--- | :--- | :--- | :--- |
| `GET` / `POST` | `/api/v1/admin/users` | Admin | ดูรายชื่อและสร้างผู้ใช้งาน |
| `PATCH` | `/api/v1/admin/users/{userId}` | Admin | แก้ไขบทบาทหรือสถานะ Active/Inactive ของผู้ใช้ |
| `GET` | `/api/v1/admin/audit-logs` | Reviewer, Admin | ดึงประวัติการแก้ไขย้อนหลัง (กรองตาม `entity_type`, `actor_id`, ช่วงวันที่) |

### 6.3 รูปแบบการตอบกลับมาตรฐาน (Response Envelope & Error Format)

#### ตัวอย่าง Success Response (List พร้อม Pagination)
```json
{
  "data": [
    {
      "id": "1024",
      "document_code": "MS-TH-0042",
      "title": "ตำรายาโบราณฉบับหลวง",
      "document_type": "สมุดไทยดำ",
      "script_type": "อักษรไทย",
      "language": "ไทย-บาลี",
      "status": "published",
      "approved_page_count": 24,
      "updated_at": "2026-12-13T10:30:00+07:00"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total_items": 158,
    "total_pages": 8
  }
}
```

#### ตัวอย่าง Transcription Page Response
```json
{
  "data": {
    "id": "5501",
    "document_id": "1024",
    "page_order": 1,
    "original_page_label": "หน้าต้น 1",
    "diplomatic_text": "นโม ตสฺส ภควโต...",
    "normalized_text": "นะโม ตัสสะ ภะคะวะโต...",
    "translation_notes": "คำนมัสการพระรัตนตรัยก่อนเริ่มตำรายา",
    "font_family_hint": "pali-thai-serif",
    "image_url": null,
    "status": "approved",
    "updated_at": "2026-12-13T11:00:00+07:00"
  }
}
```

#### ตัวอย่าง Search Result Response (Full-Text Search)
```json
{
  "data": [
    {
      "match_type": "transcription",
      "document_id": "1024",
      "document_code": "MS-TH-0042",
      "document_title": "ตำรายาโบราณฉบับหลวง",
      "page_id": "5501",
      "page_order": 1,
      "original_page_label": "หน้าต้น 1",
      "snippet": "...สูตรยาแก้ลมใช้ <mark>กานพลู</mark> และพริกไทยล่อนอย่างละหนึ่งบาท..."
    }
  ],
  "meta": {
    "query": "กานพลู",
    "page": 1,
    "limit": 20,
    "total_items": 5,
    "total_pages": 1
  }
}
```

#### ตัวอย่าง Error Response และ HTTP Status Codes
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "ข้อมูลที่ส่งมาไม่ถูกต้อง",
    "details": [
      { "field": "document_code", "message": "รหัสเอกสารนี้มีอยู่ในระบบแล้ว" }
    ]
  }
}
```
- `200 OK`: สำเร็จ (GET / PUT / PATCH)
- `201 Created`: สร้างรายการใหม่สำเร็จ (POST)
- `204 No Content`: ลบสำเร็จ (DELETE)
- `400 Bad Request`: รูปแบบคำขอ/พารามิเตอร์ไม่ถูกต้อง
- `401 Unauthorized`: ยังไม่ได้ Login หรือ Token หมดอายุ
- `403 Forbidden`: Login แล้วแต่ไม่มีสิทธิ์ตาม Role
- `404 Not Found`: ไม่พบข้อมูล (หรือข้อมูลยังเป็น Draft เมื่อ Guest เรียกดู)
- `409 Conflict`: ข้อมูลซ้ำหรือเกิดการแก้ไขชนกัน (Concurrency Conflict)
- `422 Unprocessable Entity`: ไม่ผ่านเงื่อนไข Validation
- `429 Too Many Requests`: เรียกใช้งานเกินอัตราที่กำหนด (Rate Limit)
- `500 Internal Server Error`: ข้อผิดพลาดภายในระบบ (ห้ามเปิดเผย Stack Trace หรือ SQL Error ดิบให้ผู้ใช้)

---

## 7. ความต้องการที่ไม่ใช่เชิงหน้าที่ (Non-Functional Requirements — NFR)

| รหัส | หัวข้อ | ข้อกำหนดและเกณฑ์วัดผล |
| :--- | :--- | :--- |
| **NFR-01** | **Unicode & Ancient Script Typography** | รองรับ UTF-8 ตลอดทั้งระบบ (SQL Server `NVARCHAR` + `_SC` Collation, API `charset=utf-8`, HTML5 UTF-8), รักษา Unicode Normalization (`NFC`), รองรับการโหลด Custom Web Fonts (`WOFF2`) สำหรับอักษรไทย บาลี และอักษรโบราณ (เช่น ธรรมล้านนา/ขอม) พร้อมทดสอบแล้วว่าไม่มีสระลอยหรือตัวอักษรเพี้ยน |
| **NFR-02** | **Security** | ใช้ JWT Authentication + RBAC ตรวจสิทธิ์ที่ Backend API ทุกเส้นทาง, ใช้ Parameterized Query 100% บน SQL Server เพื่อป้องกัน SQL Injection, ทำ Output Encoding / Sanitization ป้องกัน XSS (โดยเฉพาะใน Snippet ค้นหาและข้อความปริวรรต), กำหนด CORS เฉพาะ Origin ที่อนุญาต และตั้ง Rate Limiting บน `/auth/login` และ `/search` |
| **NFR-03** | **Performance** | เวลาตอบสนองของ API (P95): รายการ/รายละเอียด InfoCard และหน้าปริวรรต ≤ 500 ms, การค้นหา Full-Text Search ≤ 1.5 วินาที; บังคับ Pagination (`limit` สูงสุดไม่เกิน 100 รายการ/ครั้ง) และใช้ Database Connection Pooling |
| **NFR-04** | **Data Integrity & Auditability** | การลบมาตรฐานเป็น Soft Delete เสมอ, การจัดเรียงหน้าและลบเอกสารต้องอยู่ภายใต้ Database Transaction (ACID), และเก็บ Audit Log + Page Revision History เพื่อการอ้างอิงทางวิชาการ |
| **NFR-05** | **Extensibility (Phase 2 Readiness)** | โครงสร้าง JSON API และ Frontend Component ต้องพร้อมรองรับฟิลด์ `image_url` และ Side-by-Side Viewer ในอนาคตโดยไม่กระทบข้อมูลหรือ Endpoint เดิม |
| **NFR-06** | **Usability & Compatibility** | หน้า Public Portal รองรับ Responsive Design (Desktop, Tablet, Mobile) ส่วนหน้า Staff Workbench ออกแบบให้ใช้งานสะดวกบน Desktop และรองรับเบราว์เซอร์หลักรุ่นปัจจุบัน (Chrome, Edge, Firefox, Safari) |

---

## 8. แผนผังหน้าจอเบื้องต้น (UI / Screen Inventory)

### 8.1 ส่วนบุคคลทั่วไป (Public Web Portal)
1. **หน้าหลักและสืบค้น (Home & Global Search):** ช่องค้นหาหลัก (ค้นได้ทั้ง Metadata และเนื้อหาปริวรรต), ตัวกรองด่วนตามประเภทเอกสาร/อักษร/ภาษา, เอกสารแนะนำหรืออัปเดตล่าสุด
2. **หน้ารายการเอกสาร (Document Catalog):** แสดงผลแบบ Card/Table, แถบตัวกรองหลายเงื่อนไขด้านข้าง (Faceted Filter), ตัวเรียงลำดับ และ Pagination
3. **หน้ารายละเอียดเอกสาร (InfoCard Detail):** แสดง Metadata ครบถ้วน พร้อมสารบัญหน้าปริวรรตที่ผ่านการอนุมัติแล้ว
4. **หน้าอ่านปริวรรต (Transcription Reader):** แสดงเนื้อหาปริวรรตเต็มหน้า, แถบปรับขนาดตัวอักษรและเลือก Custom Web Font, แผงสลับแสดงคำถอดอักษรเดิมและเชิงอรรถ/คำแปล, ปุ่มเปลี่ยนหน้าก่อนหน้า-ถัดไป
5. **หน้าผลลัพธ์การค้นหาเนื้อหา (Full-Text Search Results):** แสดงรายการหน้าที่พบคำค้นพร้อม Snippet ไฮไลต์คำและลิงก์เปิดหน้าอ่านตรงจุด

### 8.2 ส่วนเจ้าหน้าที่และผู้ดูแลระบบ (Staff & Admin Workbench)
6. **หน้าเข้าสู่ระบบ (Login Page):** สำหรับ Editor, Reviewer และ Admin
7. **แดชบอร์ดภาพรวม (Staff Dashboard):** สรุปจำนวนเอกสาร (ร่าง/เผยแพร่), จำนวนหน้ารอตรวจทาน, งานที่แก้ไขล่าสุด
8. **หน้าจัดการ InfoCard (Document Management & Create/Edit Form):** ตารางจัดการเอกสารทุกสถานะ, ฟอร์มสร้าง/แก้ไข Metadata, ปุ่ม Publish/Unpublish/Soft Delete
9. **หน้าเครื่องมือปริวรรต (Transcription Editor):** รายการหน้าด้านซ้าย (รองรับจัดเรียงลำดับหน้า), พื้นที่พิมพ์ข้อความปริวรรตด้านขวาพร้อมเลือก Custom Web Font, ช่องคำแปล/เชิงอรรถ, ปุ่มบันทึก และปุ่มส่งตรวจทาน
10. **หน้าคิวตรวจทาน (Reviewer Queue & Diff View):** แสดงหน้าปริวรรตที่สถานะ `pending_review`, เปรียบเทียบกับเวอร์ชันก่อนหน้า, ปุ่มอนุมัติหรือส่งกลับแก้ไขพร้อมช่องระบุหมายเหตุ
11. **หน้าจัดการผู้ใช้และประวัติระบบ (Admin Console):** จัดการบัญชีผู้ใช้/บทบาท, ถังขยะ (Restore / Hard Delete), และหน้าค้นหา Audit Logs

---

## 9. รายการข้อมูลที่ต้องยืนยันก่อนเริ่มพัฒนา (Pre-Development Checklist)

ก่อนเข้าสู่ขั้นตอนออกแบบ Database Mapping และเขียนโค้ดจริง ควรยืนยันรายละเอียดต่อไปนี้ร่วมกับทีมฐานข้อมูลและเจ้าของโครงการ:

1. **โครงสร้างฐานข้อมูล SQL Server เดิม:** ขอ ER Diagram หรือ DDL (`CREATE TABLE`) ของตารางเดิมที่มีอยู่, เวอร์ชัน SQL Server (เช่น 2016 / 2019 / 2022), และ Collation ปัจจุบันของฐานข้อมูล เพื่อออกแบบชั้น Data Mapping Layer และตรวจสอบความพร้อมของ Unicode (`NVARCHAR`) และ Full-Text Search
2. **รายการ Custom Web Fonts:** รวบรวมไฟล์ฟอนต์ (`.ttf`/`.otf`/`.woff2`) และตรวจสอบสิทธิ์การใช้งานบนเว็บสำหรับฟอนต์อักษรโบราณและบาลีที่องค์กรใช้งานจริง (รวมถึงตรวจสอบว่ามีการใช้รหัส PUA เฉพาะฟอนต์หรือไม่)
3. **Tech Stack ที่ต้องการใช้:** ยืนยันภาษา/เฟรมเวิร์กสำหรับ Backend API (เช่น PHP/Laravel, Node.js/NestJS, .NET, Python/FastAPI) และ Frontend (เช่น React/Next.js, Vue/Nuxt) รวมถึงสภาพแวดล้อมการ Deploy
4. **นโยบายการแสดงผลหน้าปริวรรตบน Public Portal:** ยืนยันว่าหาก InfoCard มีสถานะ `published` แต่บางหน้ายังไม่ `approved` ให้แสดงเฉพาะหน้าที่ `approved` (ค่าเริ่มต้นตามเอกสารนี้) หรือต้องรอให้ `approved` ครบทุกหน้าจึงจะเผยแพร่เอกสารได้
