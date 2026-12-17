<?php
/* ==========================================================================
   خردیار — بک‌اندِ PHP برای میزبانیِ cPanel

   همان قراردادِ /api/* سرورِ پایتون (server.py + accounts.py) را پیاده می‌کند
   تا سایت روی هاستِ اشتراکیِ cPanel (Apache/LiteSpeed + PHP) بدونِ پایتون کار کند:

     POST /api/gate     → {open: bool}
     POST /api/unlock   → {password} → کوکیِ امضاشدهٔ ky_gate یا 401
     POST /api/lock     → پاک‌کردنِ کوکیِ ky_gate
     POST /api/llm      → پروکسیِ سرویسِ مدل (پیش‌فرض: Groq با مدلِ openai/gpt-oss-120b؛
                          یا دیپ‌سیکِ وب / هر سرویسِ سازگار با ai_style)
     POST /api/ai-config → تنظیماتِ عمومیِ مدل برای صفحه‌ها (مدل، نشانیِ ورکر، توکنِ ورکر)؛
                          از پنلِ مدیریت قابل تغییر است و صفحه‌ها در شروع از آن می‌خوانند
     POST /api/poetry   → جست‌وجوی گنجور با Serper (اگر کلید باشد، وگرنه [])
     POST /api/me | signup | login | logout | delete | trial | cancel | clear | save
                        → حساب‌ها و همگام‌سازیِ پیشرفت (MySQL/MariaDB یا SQLite)
     POST /api/admin/*  → پنلِ مدیریت (فقط اولین کاربرِ ثبت‌نام‌شده؛ با رمزِ مدیریت و
                          نشانیِ چرخانِ هر دقیقه‌ای؛ مدیریتِ کاربران، اشتراک‌ها و AI)

   تنظیمات: می‌توانی فایلِ kheradyar-config.php را یک پوشه بالاتر از public_html
   بگذاری و آرایه‌ای با کلیدهای gate_hash / gate_ttl / deepseek_session /
   deepseek_base / ai_style / ai_key / ai_url / ai_model /
   serper_key / socks5_proxy / db_path برگردانی. (کلیدهای قدیمیِ groq_key / groq_url هم قبول‌اند.) برای پایگاه‌دادهٔ MySQL (دیتابیسِ cPanel)
   بخشِ db را بگذار: ['db' => ['driver'=>'mysql','host'=>'localhost',
   'name'=>'...','user'=>'...','pass'=>'...']]. وگرنه SQLite فایلِ محلی به کار می‌رود.
   ========================================================================== */

declare(strict_types=1);

error_reporting(E_ALL);
ini_set('display_errors', '0');

/* ------------------------------------------------------------- تنظیمات */
$KY_CFG_FILE = dirname(__DIR__) . '/kheradyar-config.php';
/* خطای نحوی در فایلِ تنظیمات نباید کلِ api.php را ۵۰۰ کند؛ با پیش‌فرض‌ها ادامه می‌دهیم
   و خطا را در error_log می‌نویسیم. (در PHP 7+ خطای نحویِ include به‌صورت ParseError
   قابلِ گرفتن است.) */
$KY_CFG = [];
if (is_file($KY_CFG_FILE)) {
    try {
        $ky_cfg_val = include $KY_CFG_FILE;
        if (is_array($ky_cfg_val)) {
            $KY_CFG = $ky_cfg_val;
        } else {
            error_log('kheradyar config: فایل باید یک آرایه برگرداند');
        }
    } catch (Throwable $e) {
        error_log('kheradyar config: خط ' . $e->getLine() . ': ' . $e->getMessage());
    }
}

$GATE_HASH = strtolower(trim((string) ($KY_CFG['gate_hash'] ?? (getenv('KY_GATE_PASSWORD_HASH') ?: '5be0477febb5066dc7d35fe9ed8a000a304617a92d1280469e7bf2247fa541c3'))));
$GATE_TTL = (int) ($KY_CFG['gate_ttl'] ?? (getenv('KY_GATE_TTL') ?: 12 * 3600));
/* سرویسِ مدل سه سبک دارد:
   - chat     : OpenAI Chat Completions (پیش‌فرض: Groq با مدلِ openai/gpt-oss-120b) —
                عبورِ دست‌نخورده (فقط مدل با مدلِ مؤثرِ پنل/سرور عوض می‌شود).
   - responses: OpenAI Responses API (مثلِ xingchiapi با gpt-6.3-astra).
   - deepseek : نشستِ وبِ chat.deepseek.com با «توکنِ نشست» — بدونِ کلیدِ API؛
                پروکسی خودش نشست می‌سازد، چالشِ PoW را حل می‌کند و استریم را ترجمه می‌کند.
   انتخاب با ai_style در kheradyar-config.php یا AI_STYLE در محیط؛ وگرنه اگر
   نشانیِ ai_url (یا GROQ_URL) صریحاً تنظیم شده باشد از روی نشانی تشخیص داده
   می‌شود (دارای /responses → responses، وگرنه chat)، و اگر هیچ‌کدام نباشد chat. */
$DS_SESSION = trim((string) ($KY_CFG['deepseek_session'] ?? (getenv('DEEPSEEK_SESSION') ?: 'PBg+HYvG6SK8iosIg01A7RXPtyFEq6n3v14nVvmp84CWT1KXW2asIIKZ4Hi9fhGe')));
$DS_BASE = rtrim((string) ($KY_CFG['deepseek_base'] ?? (getenv('DEEPSEEK_BASE') ?: 'https://chat.deepseek.com')), '/');
$GROQ_KEY = trim((string) ($KY_CFG['ai_key'] ?? $KY_CFG['groq_key'] ?? (getenv('GROQ_API_KEY') ?: '27415fcab35c839da79da1d5080769e2f1d4cb20ce66c22537353d47ce5f18d3')));
$GROQ_URL = (string) ($KY_CFG['ai_url'] ?? $KY_CFG['groq_url'] ?? (getenv('GROQ_URL') ?: 'https://api.groq.com/openai/v1/chat/completions'));
$AI_MODEL = trim((string) ($KY_CFG['ai_model'] ?? (getenv('AI_MODEL') ?: 'openai/gpt-oss-120b')));
$AI_STYLE = strtolower(trim((string) ($KY_CFG['ai_style'] ?? (getenv('AI_STYLE') ?: ''))));
if ($AI_STYLE === '') {
    $ky_custom_url = isset($KY_CFG['ai_url']) || isset($KY_CFG['groq_url']) || (string) getenv('GROQ_URL') !== '';
    $AI_STYLE = $ky_custom_url && stripos($GROQ_URL, '/responses') !== false ? 'responses' : 'chat';
}
if ($AI_STYLE !== 'deepseek' && $AI_STYLE !== 'responses' && $AI_STYLE !== 'chat') $AI_STYLE = 'chat';
$SERPER_KEY = trim((string) ($KY_CFG['serper_key'] ?? $KY_CFG['search_key'] ?? (getenv('SERPER_API_KEY') ?: '')));
/* پروکسیِ SOCKS5 (اختیاری): host:port یا user:pass@host:port — از پنلِ مدیریت
   (proxy_socks5) هم قابل تنظیم است و بر این مقدار اولویت دارد. */
$SOCKS5_PROXY = trim((string) ($KY_CFG['socks5_proxy'] ?? $KY_CFG['proxy_socks5'] ?? (getenv('KY_SOCKS5_PROXY') ?: '')));
$DB_PATH = (string) ($KY_CFG['db_path'] ?? (getenv('KHERADYAR_DB') ?: dirname(__DIR__) . '/kheradyar-data/kheradyar.sqlite3'));

/* پایگاه‌داده: اگر در تنظیمات بخشِ db (با نامِ پایگاه‌داده) بیاید، MySQL/MariaDB
   — همان دیتابیسِ cPanel — استفاده می‌شود؛ وگرنه SQLite فایلِ محلی. */
$DB_CFG = (array) ($KY_CFG['db'] ?? []);
foreach (['driver', 'host', 'port', 'name', 'user', 'pass'] as $ky_k) {
    $ky_env = getenv('KHERADYAR_DB_' . strtoupper($ky_k));
    if ($ky_env !== false && $ky_env !== '') $DB_CFG[$ky_k] = $ky_env;
}
$DB_DRIVER = strtolower(trim((string) ($DB_CFG['driver'] ?? (!empty($DB_CFG['name']) ? 'mysql' : 'sqlite'))));
$DB_HOST = (string) ($DB_CFG['host'] ?? 'localhost');
$DB_PORT = (int) ($DB_CFG['port'] ?? 3306);
$DB_NAME = trim((string) ($DB_CFG['name'] ?? ''));
$DB_USER = trim((string) ($DB_CFG['user'] ?? ''));
$DB_PASS = (string) ($DB_CFG['pass'] ?? '');

define('KY_KEYS', ['kheradyar.darsnameh.draft', 'kheradyar.kargah.v1', 'preferences']);
define('KY_DAY', 86400);
define('KY_GROQ_MAX_BODY', 600000);
/* نشانهٔ نسخهٔ api.php؛ پنل با آن می‌فهمد فایل‌های سرور به‌روز شده‌اند یا نه */
define('KY_API_BUILD', '2026-12-16.2');

/* ------------------------------------------------------------- کمکی‌ها */
function out($code, $data) {
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function is_https() {
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (isset($_SERVER['HTTP_X_FORWARDED_PROTO']) && $_SERVER['HTTP_X_FORWARDED_PROTO'] === 'https');
}

function content_type() {
    $ct = $_SERVER['CONTENT_TYPE'] ?? ($_SERVER['HTTP_CONTENT_TYPE'] ?? '');
    return strtolower(trim(explode(';', (string) $ct)[0]));
}

function request_path() {
    $path = (string) parse_url((string) ($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH);
    $path = rawurldecode($path);
    $dir = rtrim(str_replace('\\', '/', dirname((string) ($_SERVER['SCRIPT_NAME'] ?? '/'))), '/');
    if ($dir !== '' && strpos($path, $dir . '/') === 0) {
        $path = substr($path, strlen($dir));
    }
    return $path;
}

/* ------------------------------------------------------------- دروازه */
function gate_secret() {
    global $GATE_HASH;
    return hash('sha256', $GATE_HASH . '|kheradyar-gate', true);
}

function gate_sign($exp) {
    return substr(hash_hmac('sha256', (string) $exp, gate_secret()), 0, 40);
}

function gate_token() {
    global $GATE_TTL;
    $exp = time() + $GATE_TTL;
    return $exp . '.' . gate_sign($exp);
}

function gate_open() {
    /* دروازهٔ رمز برداشته شد؛ همه صفحات و مدل آزادند. برای بازگردانی: متغیر محیطی KY_GATE_ENABLED=1 */
    if (getenv('KY_GATE_ENABLED') !== '1') return true;
    $raw = $_COOKIE['ky_gate'] ?? '';
    if (!is_string($raw) || $raw === '') return false;
    $parts = explode('.', $raw, 2);
    if (count($parts) !== 2) return false;
    list($exp, $sig) = $parts;
    if ($exp === '' || !ctype_digit($exp) || (int) $exp < time()) return false;
    return hash_equals(gate_sign($exp), $sig);
}

function set_gate_cookie($value, $maxAge) {
    setcookie('ky_gate', (string) $value, [
        'expires' => $maxAge === 0 ? time() - 3600 : time() + (int) $maxAge,
        'path' => '/',
        'httponly' => true,
        'samesite' => 'Lax',
        'secure' => is_https(),
    ]);
}

function handle_gate($action) {
    global $GATE_HASH, $GATE_TTL;

    if ($action === 'gate') {
        return out(200, ['open' => gate_open()]);
    }
    if ($action === 'lock') {
        set_gate_cookie('', 0);
        return out(200, ['ok' => true]);
    }

    $len = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
    if ($len <= 0 || $len > 512) {
        return out(400, ['error' => 'درخواست نامعتبر است.']);
    }
    $data = json_decode((string) file_get_contents('php://input'), true);
    $password = is_array($data) && isset($data['password']) ? (string) $data['password'] : '';
    $digest = hash('sha256', $password);
    if (!hash_equals($GATE_HASH, $digest)) {
        return out(401, ['error' => 'رمز نادرست است.']);
    }
    set_gate_cookie(gate_token(), $GATE_TTL);
    return out(200, ['ok' => true]);
}

/* ------------------------------------------------------------- پروکسیِ مدل */
/* دو سبکِ سرویسِ مدل پشتیبانی می‌شود:
   - chat      : OpenAI Chat Completions (/v1/chat/completions) — بدنه دست‌نخورده رد می‌شود.
   - responses : OpenAI Responses API (/v1/responses؛ پیش‌فرضِ xingchiapi) — صفحه‌ها همچنان
                 بدنهٔ Chat Completions می‌فرستند و پاسخ را به همان قالب می‌خوانند؛ این‌جا
                 درخواست به Responses ترجمه می‌شود و پاسخ (استریمی یا JSON) به قالبِ
                 Chat Completions برمی‌گردد. */

function ky_clip($s, $n) {
    $s = (string) $s;
    if (function_exists('mb_substr')) return mb_substr($s, 0, $n);
    return substr($s, 0, $n);
}

/* محتوای پیام (رشته یا آرایهٔ بخش‌ها) → متنِ ساده */
function ky_text_content($content) {
    if (is_string($content)) return $content;
    if (is_array($content)) {
        $parts = [];
        foreach ($content as $p) {
            if (is_string($p)) {
                $parts[] = $p;
            } elseif (is_array($p)) {
                if (isset($p['text']) && is_string($p['text'])) $parts[] = $p['text'];
                elseif (isset($p['content']) && is_string($p['content'])) $parts[] = $p['content'];
            }
        }
        return implode("\n", $parts);
    }
    return '';
}

/* بدنهٔ Chat Completions → بدنهٔ Responses API */
function ky_responses_body($payload) {
    global $AI_MODEL;
    $instructions = [];
    $input = [];
    foreach ($payload['messages'] as $m) {
        if (!is_array($m)) continue;
        $role = strtolower((string) ($m['role'] ?? 'user'));
        $text = ky_text_content($m['content'] ?? '');
        if ($role === 'system' || $role === 'developer') {
            if ($text !== '') $instructions[] = $text;
            continue;
        }
        if ($role !== 'user' && $role !== 'assistant') $role = 'user';
        $input[] = ['role' => $role, 'content' => $text];
    }
    if (!$input) $input[] = ['role' => 'user', 'content' => ''];
    $model = $AI_MODEL !== '' ? $AI_MODEL : trim((string) ($payload['model'] ?? ''));
    $out = [
        'model' => $model,
        'input' => $input,
        /* xingchiapi فقط پاسخِ استریمی را می‌پذیرد؛ اگر کلاینت stream نخواسته باشد،
           پروکسی تکه‌ها را جمع می‌کند و در پایان یک JSON کامل برمی‌گرداند. */
        'stream' => true,
        'store' => false,
    ];
    if ($instructions) $out['instructions'] = implode("\n\n", $instructions);
    $max = (int) ($payload['max_completion_tokens'] ?? $payload['max_tokens'] ?? 0);
    if ($max > 0) $out['max_output_tokens'] = min(32768, max(16, $max));
    return $out;
}

/* متنِ نهایی از پاسخِ Responses (غیرِ استریمی یا response.completed) */
function ky_responses_text($resp) {
    if (!is_array($resp)) return '';
    if (isset($resp['output_text']) && is_string($resp['output_text']) && $resp['output_text'] !== '') {
        return $resp['output_text'];
    }
    $text = '';
    $items = isset($resp['output']) && is_array($resp['output']) ? $resp['output'] : [];
    foreach ($items as $item) {
        if (!is_array($item)) continue;
        $content = isset($item['content']) && is_array($item['content']) ? $item['content'] : [];
        foreach ($content as $c) {
            if (!is_array($c)) continue;
            $type = isset($c['type']) ? (string) $c['type'] : '';
            if (($type === '' || $type === 'output_text' || $type === 'text') && isset($c['text']) && is_string($c['text'])) {
                $text .= $c['text'];
            }
        }
    }
    return $text;
}

function ky_error_message($j) {
    if (is_array($j)) {
        if (isset($j['error'])) {
            if (is_array($j['error']) && isset($j['error']['message'])) return (string) $j['error']['message'];
            if (is_string($j['error'])) return $j['error'];
        }
        if (isset($j['response']['error']['message'])) return (string) $j['response']['error']['message'];
        if (isset($j['message']) && is_string($j['message'])) return $j['message'];
        if (isset($j['detail'])) {
            return is_string($j['detail']) ? $j['detail'] : json_encode($j['detail'], JSON_UNESCAPED_UNICODE);
        }
    }
    return '';
}

/* یک تکهٔ SSE به قالبِ Chat Completions */
function ky_sse_chunk($delta, $finish = null) {
    $chunk = [
        'id' => 'chatcmpl-kheradyar',
        'object' => 'chat.completion.chunk',
        'created' => time(),
        'model' => 'kheradyar',
        'choices' => [[
            'index' => 0,
            'delta' => $delta,
            'finish_reason' => $finish,
        ]],
    ];
    return 'data: ' . json_encode($chunk, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n\n";
}

/* پاسخِ کاملِ Chat Completions (غیرِ استریمی) */
function ky_send_completion($text, $model = '') {
    global $AI_MODEL;
    $m = $model !== '' ? $model : ($AI_MODEL !== '' ? $AI_MODEL : 'kheradyar');
    $completion = [
        'id' => 'chatcmpl-kheradyar',
        'object' => 'chat.completion',
        'created' => time(),
        'model' => $m,
        'choices' => [[
            'index' => 0,
            'message' => ['role' => 'assistant', 'content' => (string) $text],
            'finish_reason' => 'stop',
        ]],
    ];
    http_response_code(200);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($completion, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

/* یک خطِ SSE از Responses → یک یا چند تکهٔ SSE به قالبِ Chat Completions.
   $st: ['text' => bool (آیا متنی فرستاده شد)، 'done' => bool، 'agg' => متنِ جمع‌شده، 'error' => پیامِ خطا] */
function ky_responses_line($line, &$st) {
    $line = rtrim($line, "\r\n");
    if ($line === '' || $line[0] === ':') return '';
    if (strncmp($line, 'data:', 5) !== 0) return '';
    $payload = trim(substr($line, 5));
    if ($payload === '' || $payload === '[DONE]') return '';
    $j = json_decode($payload, true);
    if (!is_array($j)) return '';

    $type = isset($j['type']) ? (string) $j['type'] : '';
    if ($type === '' && isset($j['choices'])) {
        /* سرویس‌دهنده خودش قالبِ Chat Completions فرستاده */
        if (isset($j['choices'][0]['delta']['content']) && is_string($j['choices'][0]['delta']['content'])) {
            $st['agg'] .= $j['choices'][0]['delta']['content'];
            $st['text'] = true;
        }
        return 'data: ' . $payload . "\n\n";
    }

    if ($type === 'response.output_text.delta') {
        $d = isset($j['delta']) && is_string($j['delta']) ? $j['delta'] : '';
        if ($d === '') return '';
        $st['text'] = true;
        $st['agg'] .= $d;
        return ky_sse_chunk(['content' => $d]);
    }

    if ($type === 'response.reasoning_summary_text.delta' || $type === 'response.reasoning_text.delta') {
        $d = isset($j['delta']) && is_string($j['delta']) ? $j['delta'] : '';
        if ($d === '') return '';
        return ky_sse_chunk(['reasoning' => $d]);
    }

    if ($type === 'response.completed' || $type === 'response.incomplete' || $type === 'response.failed' || $type === 'response.cancelled') {
        $out = '';
        $resp = isset($j['response']) && is_array($j['response']) ? $j['response'] : [];
        if ($type === 'response.completed' && empty($st['text'])) {
            /* بعضی سرویس‌دهنده‌ها فقط رویدادِ نهایی را می‌فرستند */
            $txt = ky_responses_text($resp);
            if ($txt !== '') {
                $st['text'] = true;
                $st['agg'] .= $txt;
                $out .= ky_sse_chunk(['content' => $txt]);
            }
        }
        if ($type === 'response.failed' || $type === 'response.cancelled') {
            $msg = ky_error_message($resp);
            if ($msg === '') $msg = ky_error_message($j);
            if ($msg === '') $msg = 'سرویسِ مدل پاسخ را نیمه‌کاره رها کرد.';
            $st['error'] = $msg;
            $out .= 'data: ' . json_encode(['error' => ['message' => $msg]], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n\n";
        }
        $finish = $type === 'response.incomplete' ? 'length' : 'stop';
        $out .= ky_sse_chunk(new stdClass(), $finish);
        $out .= "data: [DONE]\n\n";
        $st['done'] = true;
        return $out;
    }

    if ($type === 'error' || $type === 'response.error') {
        $msg = ky_error_message($j);
        if ($msg === '') $msg = 'خطای سرویسِ مدل در میانهٔ پاسخ.';
        $st['error'] = $msg;
        $st['done'] = true;
        return 'data: ' . json_encode(['error' => ['message' => $msg]], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n\n"
            . ky_sse_chunk(new stdClass(), 'stop') . "data: [DONE]\n\n";
    }

    return '';
}


/* --------------------------------------------------- دیپسیک (نشستِ وب)
   chat.deepseek.com کلیدِ API نمی‌خواهد؛ با «توکنِ نشستِ» حساب (userToken) کار
   می‌کند. جریان: ساختِ نشست → چالشِ PoW (DeepSeekHashV1) → حلِ nonce →
   POST /api/v0/chat/completion (SSE) → حذفِ نشست. پاسخِ SSEِ دیپسیک به قالبِ
   Chat Completions ترجمه می‌شود. */

/* DeepSeekHashV1 = SHA3-256 با Keccak-f[1600] بدونِ دورِ 0 (فقط دورهای 1..23) */
function ky_ds_perm23(&$s) {
    static $rc = null;
    if ($rc === null) {
        $pairs = array(
            array(0x00000000, 0x00000001), array(0x00000000, 0x00008082), array(0x80000000, 0x0000808A), array(0x80000000, 0x80008000),
            array(0x00000000, 0x0000808B), array(0x00000000, 0x80000001), array(0x80000000, 0x80008081), array(0x80000000, 0x00008009),
            array(0x00000000, 0x0000008A), array(0x00000000, 0x00000088), array(0x00000000, 0x80008009), array(0x00000000, 0x8000000A),
            array(0x00000000, 0x8000808B), array(0x80000000, 0x0000008B), array(0x80000000, 0x00008089), array(0x80000000, 0x00008003),
            array(0x80000000, 0x00008002), array(0x80000000, 0x00000080), array(0x00000000, 0x0000800A), array(0x80000000, 0x8000000A),
            array(0x80000000, 0x80008081), array(0x80000000, 0x00008080), array(0x00000000, 0x80000001), array(0x80000000, 0x80008008),
        );
        $rc = array();
        foreach ($pairs as $i => $p) {
            $hi = $p[0];
            $rc[$i] = ($hi >= 0x80000000) ? (($hi - 0x100000000) * 4294967296 + $p[1]) : ($hi * 4294967296 + $p[1]);
        }
    }
    $a0 = $s[0]; $a1 = $s[1]; $a2 = $s[2]; $a3 = $s[3]; $a4 = $s[4];
    $a5 = $s[5]; $a6 = $s[6]; $a7 = $s[7]; $a8 = $s[8]; $a9 = $s[9];
    $a10 = $s[10]; $a11 = $s[11]; $a12 = $s[12]; $a13 = $s[13]; $a14 = $s[14];
    $a15 = $s[15]; $a16 = $s[16]; $a17 = $s[17]; $a18 = $s[18]; $a19 = $s[19];
    $a20 = $s[20]; $a21 = $s[21]; $a22 = $s[22]; $a23 = $s[23]; $a24 = $s[24];
    for ($r = 1; $r < 24; $r++) {
        $c0 = $a0 ^ $a5 ^ $a10 ^ $a15 ^ $a20;
        $c1 = $a1 ^ $a6 ^ $a11 ^ $a16 ^ $a21;
        $c2 = $a2 ^ $a7 ^ $a12 ^ $a17 ^ $a22;
        $c3 = $a3 ^ $a8 ^ $a13 ^ $a18 ^ $a23;
        $c4 = $a4 ^ $a9 ^ $a14 ^ $a19 ^ $a24;
        $d0 = $c4 ^ (($c1 << 1) | (($c1 >> 63) & 0x1));
        $d1 = $c0 ^ (($c2 << 1) | (($c2 >> 63) & 0x1));
        $d2 = $c1 ^ (($c3 << 1) | (($c3 >> 63) & 0x1));
        $d3 = $c2 ^ (($c4 << 1) | (($c4 >> 63) & 0x1));
        $d4 = $c3 ^ (($c0 << 1) | (($c0 >> 63) & 0x1));
        $a0 ^= $d0; $a5 ^= $d0; $a10 ^= $d0; $a15 ^= $d0; $a20 ^= $d0;
        $a1 ^= $d1; $a6 ^= $d1; $a11 ^= $d1; $a16 ^= $d1; $a21 ^= $d1;
        $a2 ^= $d2; $a7 ^= $d2; $a12 ^= $d2; $a17 ^= $d2; $a22 ^= $d2;
        $a3 ^= $d3; $a8 ^= $d3; $a13 ^= $d3; $a18 ^= $d3; $a23 ^= $d3;
        $a4 ^= $d4; $a9 ^= $d4; $a14 ^= $d4; $a19 ^= $d4; $a24 ^= $d4;

        $b0 = $a0;
        $b10 = (($a1 << 1) | (($a1 >> 63) & 0x1));
        $b20 = (($a2 << 62) | (($a2 >> 2) & 0x3FFFFFFFFFFFFFFF));
        $b5 = (($a3 << 28) | (($a3 >> 36) & 0xFFFFFFF));
        $b15 = (($a4 << 27) | (($a4 >> 37) & 0x7FFFFFF));
        $b16 = (($a5 << 36) | (($a5 >> 28) & 0xFFFFFFFFF));
        $b1 = (($a6 << 44) | (($a6 >> 20) & 0xFFFFFFFFFFF));
        $b11 = (($a7 << 6) | (($a7 >> 58) & 0x3F));
        $b21 = (($a8 << 55) | (($a8 >> 9) & 0x7FFFFFFFFFFFFF));
        $b6 = (($a9 << 20) | (($a9 >> 44) & 0xFFFFF));
        $b7 = (($a10 << 3) | (($a10 >> 61) & 0x7));
        $b17 = (($a11 << 10) | (($a11 >> 54) & 0x3FF));
        $b2 = (($a12 << 43) | (($a12 >> 21) & 0x7FFFFFFFFFF));
        $b12 = (($a13 << 25) | (($a13 >> 39) & 0x1FFFFFF));
        $b22 = (($a14 << 39) | (($a14 >> 25) & 0x7FFFFFFFFF));
        $b23 = (($a15 << 41) | (($a15 >> 23) & 0x1FFFFFFFFFF));
        $b8 = (($a16 << 45) | (($a16 >> 19) & 0x1FFFFFFFFFFF));
        $b18 = (($a17 << 15) | (($a17 >> 49) & 0x7FFF));
        $b3 = (($a18 << 21) | (($a18 >> 43) & 0x1FFFFF));
        $b13 = (($a19 << 8) | (($a19 >> 56) & 0xFF));
        $b14 = (($a20 << 18) | (($a20 >> 46) & 0x3FFFF));
        $b24 = (($a21 << 2) | (($a21 >> 62) & 0x3));
        $b9 = (($a22 << 61) | (($a22 >> 3) & 0x1FFFFFFFFFFFFFFF));
        $b19 = (($a23 << 56) | (($a23 >> 8) & 0xFFFFFFFFFFFFFF));
        $b4 = (($a24 << 14) | (($a24 >> 50) & 0x3FFF));

        $a0 = $b0 ^ ((~$b1) & $b2);
        $a1 = $b1 ^ ((~$b2) & $b3);
        $a2 = $b2 ^ ((~$b3) & $b4);
        $a3 = $b3 ^ ((~$b4) & $b0);
        $a4 = $b4 ^ ((~$b0) & $b1);
        $a5 = $b5 ^ ((~$b6) & $b7);
        $a6 = $b6 ^ ((~$b7) & $b8);
        $a7 = $b7 ^ ((~$b8) & $b9);
        $a8 = $b8 ^ ((~$b9) & $b5);
        $a9 = $b9 ^ ((~$b5) & $b6);
        $a10 = $b10 ^ ((~$b11) & $b12);
        $a11 = $b11 ^ ((~$b12) & $b13);
        $a12 = $b12 ^ ((~$b13) & $b14);
        $a13 = $b13 ^ ((~$b14) & $b10);
        $a14 = $b14 ^ ((~$b10) & $b11);
        $a15 = $b15 ^ ((~$b16) & $b17);
        $a16 = $b16 ^ ((~$b17) & $b18);
        $a17 = $b17 ^ ((~$b18) & $b19);
        $a18 = $b18 ^ ((~$b19) & $b15);
        $a19 = $b19 ^ ((~$b15) & $b16);
        $a20 = $b20 ^ ((~$b21) & $b22);
        $a21 = $b21 ^ ((~$b22) & $b23);
        $a22 = $b22 ^ ((~$b23) & $b24);
        $a23 = $b23 ^ ((~$b24) & $b20);
        $a24 = $b24 ^ ((~$b20) & $b21);

        $a0 ^= $rc[$r];
    }
    $s[0] = $a0; $s[1] = $a1; $s[2] = $a2; $s[3] = $a3; $s[4] = $a4;
    $s[5] = $a5; $s[6] = $a6; $s[7] = $a7; $s[8] = $a8; $s[9] = $a9;
    $s[10] = $a10; $s[11] = $a11; $s[12] = $a12; $s[13] = $a13; $s[14] = $a14;
    $s[15] = $a15; $s[16] = $a16; $s[17] = $a17; $s[18] = $a18; $s[19] = $a19;
    $s[20] = $a20; $s[21] = $a21; $s[22] = $a22; $s[23] = $a23; $s[24] = $a24;
}

function ky_ds_hash($data) {
    $rate = 136;
    $len = strlen($data);
    $s = array_fill(0, 25, 0);
    $off = 0;
    while ($off + $rate <= $len) {
        $lanes = unpack('q*', substr($data, $off, $rate));
        for ($i = 0; $i < 17; $i++) $s[$i] ^= $lanes[$i + 1];
        ky_ds_perm23($s);
        $off += $rate;
    }
    $tail = substr($data, $off);
    $tlen = strlen($tail);
    $block = $tail . str_repeat("\0", $rate - $tlen);
    $block[$tlen] = "\x06";
    $block[$rate - 1] = chr(ord($block[$rate - 1]) | 0x80);
    $lanes = unpack('q*', $block);
    for ($i = 0; $i < 17; $i++) $s[$i] ^= $lanes[$i + 1];
    ky_ds_perm23($s);
    $out = '';
    for ($i = 0; $i < 4; $i++) $out .= pack('q', $s[$i]);
    return $out;
}

/* حلِ PoW: کوچک‌ترین nonce در [0, difficulty) که DeepSeekHashV1(salt_expire_nonce) برابرِ challenge باشد */
function ky_ds_solve_pow($challengeHex, $salt, $expireAt, $difficulty) {
    $target = @hex2bin($challengeHex);
    if ($target === false || strlen($target) !== 32) return -1;
    if ($difficulty <= 0) $difficulty = 144000;
    $tl = unpack('q*', $target);
    $t0 = $tl[1]; $t1 = $tl[2]; $t2 = $tl[3]; $t3 = $tl[4];
    $prefix = $salt . '_' . $expireAt . '_';
    $rate = 136;
    $plen = strlen($prefix);
    if ($plen >= $rate) {
        for ($n = 0; $n < $difficulty; $n++) {
            if (ky_ds_hash($prefix . $n) === $target) return $n;
        }
        return -1;
    }
    $buf = $prefix . str_repeat("\0", $rate - $plen);
    $buf[$rate - 1] = "\x80";
    $base = array_values(unpack('q*', $buf));
    $base = array_merge($base, array_fill(0, 8, 0));
    for ($n = 0; $n < $difficulty; $n++) {
        $ds = (string) $n;
        $L = strlen($ds);
        $s = $base;
        $lane = $plen >> 3;
        $off = $plen & 7;
        $chunk = $ds . "\x06";
        $clen = $L + 1;
        $first = 8 - $off;
        if ($clen <= $first) {
            $seg = str_repeat("\0", $off) . $chunk . str_repeat("\0", $first - $clen);
            $u = unpack('q', $seg);
            $s[$lane] ^= $u[1];
        } else {
            $seg = str_repeat("\0", $off) . substr($chunk, 0, $first);
            $u = unpack('q', $seg);
            $s[$lane] ^= $u[1];
            $rest = substr($chunk, $first);
            $seg2 = $rest . str_repeat("\0", 8 - strlen($rest));
            $u2 = unpack('q', $seg2);
            $s[$lane + 1] ^= $u2[1];
        }
        ky_ds_perm23($s);
        if ($s[0] === $t0 && $s[1] === $t1 && $s[2] === $t2 && $s[3] === $t3) return $n;
    }
    return -1;
}

/* پیام‌های Chat Completions → یک متنِ prompt برای وبِ دیپسیک */
function ky_ds_prompt($messages) {
    $sys = [];
    $turns = [];
    foreach ($messages as $m) {
        if (!is_array($m)) continue;
        $role = strtolower((string) ($m['role'] ?? 'user'));
        $text = ky_text_content($m['content'] ?? '');
        if (trim($text) === '') continue;
        if ($role === 'system' || $role === 'developer') {
            $sys[] = $text;
            continue;
        }
        $turns[] = ['role' => $role === 'assistant' ? 'assistant' : 'user', 'text' => $text];
    }
    $prompt = '';
    if ($sys) $prompt .= implode("\n\n", $sys) . "\n\n";
    if (count($turns) > 1) {
        $prompt .= "--- تاریخچهٔ گفتگو ---\n";
        $n = count($turns);
        for ($i = 0; $i < $n - 1; $i++) {
            $prompt .= ($turns[$i]['role'] === 'assistant' ? 'دستیار' : 'کاربر') . ': ' . $turns[$i]['text'] . "\n";
        }
        $prompt .= "--- پایانِ تاریخچه ---\n\n";
    }
    if ($turns) $prompt .= $turns[count($turns) - 1]['text'];
    return $prompt;
}

function ky_ds_headers($extra) {
    global $DS_SESSION;
    $h = [
        'Content-Type: application/json',
        'User-Agent: DeepSeek/2.0.4 Android/35',
        'x-client-platform: android',
        'x-client-version: 2.0.4',
        'x-client-locale: zh_CN',
        'authorization: Bearer ' . $DS_SESSION,
    ];
    $accept = 'Accept: application/json';
    if (is_array($extra)) {
        foreach ($extra as $x) {
            if (stripos((string) $x, 'accept:') === 0) $accept = (string) $x;
            else $h[] = (string) $x;
        }
    }
    $h[] = $accept;
    return $h;
}

/* درخواستِ کوتاهِ JSON به APIِ وبِ دیپسیک */
function ky_ds_http($path, $body, $extra, $timeout) {
    global $DS_BASE;
    $json = $body === null ? '' : json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $r = ky_curl_fetch($DS_BASE . $path, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => $json,
        CURLOPT_HTTPHEADER => ky_ds_headers($extra),
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => $timeout,
        CURLOPT_CONNECTTIMEOUT => 15,
    ], [429]);
    if ($r['body'] === false) return ['status' => 0, 'raw' => '', 'json' => null];
    return ['status' => $r['code'], 'raw' => (string) $r['body'], 'json' => json_decode((string) $r['body'], true)];
}

function ky_ds_errmsg($json, $raw) {
    if (is_array($json)) {
        $m = ky_error_message($json);
        if ($m !== '') return $m;
        if (isset($json['msg']) && is_string($json['msg']) && $json['msg'] !== '') return $json['msg'];
        if (isset($json['data']['biz_msg']) && is_string($json['data']['biz_msg']) && $json['data']['biz_msg'] !== '') return $json['data']['biz_msg'];
    }
    $t = trim(preg_replace('/\s+/', ' ', strip_tags((string) $raw)));
    return $t !== '' ? ky_clip($t, 200) : '';
}

/* خطای مراحلِ مقدماتی (ساختِ نشست/چالش) → پاسخِ مناسب به کلاینت */
function ky_ds_error_out($r) {
    $status = (int) ($r['status'] ?? 0);
    $json = $r['json'] ?? null;
    $msg = ky_ds_errmsg($json, $r['raw'] ?? '');
    $code = 0;
    if (is_array($json)) {
        $code = (int) ($json['code'] ?? 0);
        if (!$code && isset($json['data']['biz_code'])) $code = (int) $json['data']['biz_code'];
    }
    if ($status === 401 || $status === 403 || in_array($code, [40001, 40002, 40003], true)) {
        return out(401, ['error' => ['message' => 'نشستِ دیپسیک معتبر نیست یا منقضی شده است؛ از chat.deepseek.com توکنِ تازه بگیر و در تنظیمات بگذار.']]);
    }
    if ($status === 429) {
        return out(429, ['error' => ['message' => 'دیپسیک الان شلوغ است (۴۲۹). کمی بعد دوباره امتحان کن.' . ($msg !== '' ? ' — ' . $msg : '')]]);
    }
    if ($msg === '') $msg = 'خطای سرویسِ دیپسیک (کد ' . $status . ').';
    return out(502, ['error' => ['message' => 'دیپسیک: ' . $msg]]);
}

function ky_ds_delete_session($sid) {
    if ($sid === '') return;
    ky_ds_http('/api/v0/chat_session/delete', ['chat_session_id' => $sid], null, 6);
}

function ky_ds_skip_path($path) {
    if ($path === '') return false;
    if (strpos($path, 'quasi_status') !== false || strpos($path, 'elapsed_secs') !== false
        || strpos($path, 'token_usage') !== false || strpos($path, 'pending_fragment') !== false
        || strpos($path, 'conversation_mode') !== false || $path === 'response/search_status') return true;
    if (preg_match('#^response/fragments/-?\d+/(status|results|elapsed_secs)$#', $path)) return true;
    return false;
}

/* فرستادنِ محتوای فهرستِ کاملِ fragmentها (snapshot/envelope) با حذفِ تکراری‌ها */
function ky_ds_emit_snapshot($frags, &$pieces, &$st) {
    $full = ['text' => '', 'reasoning' => ''];
    foreach ($frags as $frag) {
        if (!is_array($frag)) continue;
        $t = strtoupper((string) ($frag['type'] ?? ''));
        $k = ($t === 'THINK' || $t === 'THINKING') ? 'reasoning' : 'text';
        if ($t === 'THINK' || $t === 'THINKING' || $t === 'RESPONSE') $st['cur'] = $k;
        $c = isset($frag['content']) && is_string($frag['content']) ? $frag['content'] : '';
        if ($c !== '') $full[$k] .= $c;
    }
    foreach (['reasoning', 'text'] as $k) {
        $f = $full[$k];
        if ($f === '') continue;
        $sent = $k === 'reasoning' ? $st['sent_r'] : $st['sent_t'];
        if ($sent === '') {
            $pieces[] = [$k, $f];
        } elseif (strpos($f, $sent) === 0) {
            $rem = substr($f, strlen($sent));
            if ($rem !== '') $pieces[] = [$k, $rem];
        }
    }
}

/* جمع‌کردنِ تکه‌های متنی از وصله‌های (patch) دیپسیک */
function ky_ds_collect($path, $op, $v, &$pieces, &$st, &$finished) {
    if (ky_ds_skip_path($path)) return;
    if (is_string($v)) {
        if ($path === 'response/status' || $path === 'status') {
            if (strtoupper(trim($v)) === 'FINISHED') $finished = true;
            return;
        }
        if ($v === '' || strtoupper(trim($v)) === 'FINISHED') return;
        if ($path === '') {
            $pieces[] = [$st['cur'] === 'reasoning' ? 'reasoning' : 'text', $v];
            return;
        }
        if (strpos($path, 'thinking') !== false) {
            $pieces[] = ['reasoning', $v];
            return;
        }
        if ($path === 'response/content' || substr($path, -8) === '/content') {
            $pieces[] = [$st['cur'] === 'reasoning' ? 'reasoning' : 'text', $v];
        }
        return;
    }
    if (!is_array($v)) return;
    if ($path === 'response/fragments' && $op !== 'APPEND') {
        ky_ds_emit_snapshot($v, $pieces, $st);
        return;
    }
    /* پوششِ پاسخ (envelope) یا شیءِ fragment */
    if (isset($v['response']) || isset($v['fragments']) || isset($v['text']) || isset($v['content']) || isset($v['type'])) {
        $resp = isset($v['response']) && is_array($v['response']) ? $v['response'] : $v;
        if (isset($resp['fragments']) && is_array($resp['fragments'])) {
            ky_ds_emit_snapshot($resp['fragments'], $pieces, $st);
        }
        if (isset($resp['text']) && is_string($resp['text']) && $resp['text'] !== '') {
            $pieces[] = [strpos($path, 'thinking') !== false ? 'reasoning' : 'text', $resp['text']];
        }
        if (!isset($resp['fragments']) && isset($resp['content']) && is_string($resp['content']) && $resp['content'] !== '') {
            $t = strtoupper((string) ($resp['type'] ?? ''));
            $k = ($t === 'THINK' || $t === 'THINKING') ? 'reasoning' : 'text';
            if ($t === 'THINK' || $t === 'THINKING' || $t === 'RESPONSE') $st['cur'] = $k;
            $pieces[] = [$k, $resp['content']];
        }
        return;
    }
    /* فهرستِ وصله‌ها (BATCH) یا fragmentهای APPEND */
    foreach ($v as $item) {
        if (!is_array($item)) continue;
        $ip = isset($item['p']) && is_string($item['p']) ? $item['p'] : '';
        if (array_key_exists('v', $item)) {
            ky_ds_collect($ip, '', $item['v'], $pieces, $st, $finished);
        } elseif (isset($item['content']) && is_string($item['content']) && $item['content'] !== '') {
            $t = strtoupper((string) ($item['type'] ?? ''));
            $k = ($t === 'THINK' || $t === 'THINKING') ? 'reasoning' : 'text';
            if ($t === 'THINK' || $t === 'THINKING' || $t === 'RESPONSE') $st['cur'] = $k;
            $pieces[] = [$k, $item['content']];
        }
    }
}

function ky_ds_stream_error(&$st, $msg) {
    $st['error'] = $msg;
    $st['done'] = true;
    return 'data: ' . json_encode(['error' => ['message' => $msg]], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n\n"
        . ky_sse_chunk(new stdClass(), 'stop') . "data: [DONE]\n\n";
}

/* یک خطِ SSEِ دیپسیک → تکه‌های SSE به قالبِ Chat Completions */
function ky_ds_sse_line($line, &$st) {
    if (!empty($st['done'])) return '';
    $line = rtrim($line, "\r\n");
    if ($line === '' || $line[0] === ':') return '';
    if (strncmp($line, 'data:', 5) !== 0) return '';
    $payload = trim(substr($line, 5));
    if ($payload === '' || $payload === '[DONE]') return '';
    $j = json_decode($payload, true);
    if (!is_array($j)) return '';
    if (isset($j['error'])) {
        $m = is_array($j['error']) ? (string) ($j['error']['message'] ?? '') : (string) $j['error'];
        return ky_ds_stream_error($st, $m !== '' ? $m : 'خطای دیپسیک در میانهٔ پاسخ.');
    }
    if (isset($j['code']) && $j['code'] === 'content_filter') {
        return ky_ds_stream_error($st, 'پاسخ توسط فیلترِ محتوای دیپسیک مسدود شد.');
    }
    if (!array_key_exists('v', $j)) return '';
    $path = isset($j['p']) && is_string($j['p']) ? $j['p'] : '';
    $op = isset($j['o']) && is_string($j['o']) ? strtoupper($j['o']) : '';
    $pieces = [];
    $finished = false;
    ky_ds_collect($path, $op, $j['v'], $pieces, $st, $finished);
    $out = '';
    foreach ($pieces as $pc) {
        if ($pc[0] === 'reasoning') {
            $st['sent_r'] .= $pc[1];
            $out .= ky_sse_chunk(['reasoning' => $pc[1]]);
        } else {
            $st['sent_t'] .= $pc[1];
            $st['agg'] .= $pc[1];
            $st['text'] = true;
            $out .= ky_sse_chunk(['content' => $pc[1]]);
        }
    }
    if ($finished) {
        $st['done'] = true;
        $out .= ky_sse_chunk(new stdClass(), 'stop');
        $out .= "data: [DONE]\n\n";
    }
    return $out;
}

/* پروکسیِ کاملِ سبکِ «deepseek» (نشستِ وب) */
function proxy_deepseek($payload, $stream) {
    global $DS_SESSION, $DS_BASE;

    if ($DS_SESSION === '') {
        return out(503, ['error' => ['message' => 'نشستِ دیپسیک روی سرور تنظیم نشده است (deepseek_session).']]);
    }
    if (!function_exists('curl_init')) {
        return out(502, ['error' => ['message' => 'افزونهٔ curl روی هاست فعال نیست.']]);
    }
    $model = (string) ($payload['model'] ?? 'deepseek-chat');
    $think = (bool) preg_match('/reasoner|think|r1|reasoning/i', $model);
    $prompt = ky_ds_prompt($payload['messages']);
    if (trim($prompt) === '') {
        return out(400, ['error' => ['message' => 'متنِ درخواست خالی است.']]);
    }

    /* ۱) ساختِ نشست */
    $r = ky_ds_http('/api/v0/chat_session/create', new stdClass(), null, 25);
    if ($r['status'] === 0) return out(502, ['error' => ['message' => 'ارتباط با chat.deepseek.com برقرار نشد.']]);
    $sid = '';
    if (is_array($r['json']) && isset($r['json']['data']['biz_data']['chat_session']['id'])) {
        $sid = (string) $r['json']['data']['biz_data']['chat_session']['id'];
    }
    if ($sid === '') return ky_ds_error_out($r);

    /* ۲) چالشِ PoW و حلِ آن */
    $r = ky_ds_http('/api/v0/chat/create_pow_challenge', ['target_path' => '/api/v0/chat/completion'], null, 25);
    $ch = is_array($r['json']) && isset($r['json']['data']['biz_data']['challenge']) ? $r['json']['data']['biz_data']['challenge'] : null;
    if (!is_array($ch) || empty($ch['challenge']) || empty($ch['salt'])) {
        ky_ds_delete_session($sid);
        return ky_ds_error_out($r);
    }
    if ((string) ($ch['algorithm'] ?? '') !== 'DeepSeekHashV1') {
        ky_ds_delete_session($sid);
        return out(502, ['error' => ['message' => 'الگوریتمِ PoWِ دیپسیک پشتیبانی نمی‌شود: ' . (string) ($ch['algorithm'] ?? '?')]]);
    }
    @set_time_limit(0);
    $answer = ky_ds_solve_pow((string) $ch['challenge'], (string) $ch['salt'], (int) ($ch['expire_at'] ?? 0), (int) ($ch['difficulty'] ?? 144000));
    if ($answer < 0) {
        ky_ds_delete_session($sid);
        return out(502, ['error' => ['message' => 'حلِ چالشِ PoWِ دیپسیک ممکن نشد.']]);
    }
    $powHeader = base64_encode(json_encode([
        'algorithm' => (string) $ch['algorithm'],
        'challenge' => (string) $ch['challenge'],
        'salt' => (string) $ch['salt'],
        'answer' => $answer,
        'signature' => (string) ($ch['signature'] ?? ''),
        'target_path' => (string) ($ch['target_path'] ?? '/api/v0/chat/completion'),
    ], JSON_UNESCAPED_SLASHES));

    /* ۳) ارسالِ completion و ترجمهٔ استریم */
    while (ob_get_level() > 0) {
        @ob_end_clean();
    }
    @set_time_limit(0);

    $emit_sse_headers = function () {
        http_response_code(200);
        header('Content-Type: text/event-stream; charset=utf-8');
        header('Cache-Control: no-store');
        header('X-Accel-Buffering: no');
    };

    $body = json_encode([
        'chat_session_id' => $sid,
        'parent_message_id' => null,
        'prompt' => $prompt,
        'ref_file_ids' => [],
        'thinking_enabled' => $think,
        'search_enabled' => false,
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

    $proxies = ky_proxy_order();
    if (!$proxies) $proxies = [null];
    $lastCurlErr = '';
    foreach ($proxies as $pi => $proxy) {
    $moreProxy = $pi < count($proxies) - 1;
    $status = 0;
    $ct = '';
    $mode = '';
    $rawBuf = '';
    $sseBuf = '';
    $st = ['done' => false, 'agg' => '', 'error' => '', 'text' => false, 'cur' => $think ? 'reasoning' : 'text', 'sent_t' => '', 'sent_r' => ''];

    $chh = curl_init($DS_BASE . '/api/v0/chat/completion');
    curl_setopt_array($chh, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => $body,
        CURLOPT_HTTPHEADER => ky_ds_headers(['x-ds-pow-response: ' . $powHeader, 'Accept: text/event-stream']),
        CURLOPT_HEADER => false,
        CURLOPT_TIMEOUT => 300,
        CURLOPT_CONNECTTIMEOUT => 20,
        CURLOPT_HEADERFUNCTION => function ($ch, $line) use (&$status, &$ct) {
            $t = trim($line);
            if (stripos($t, 'HTTP/') === 0) {
                $p = explode(' ', $t);
                $status = (int) ($p[1] ?? 0);
            } elseif (stripos($t, 'content-type:') === 0) {
                $ct = trim(substr($t, 13));
            }
            return strlen($line);
        },
        CURLOPT_WRITEFUNCTION => function ($ch, $chunk) use (&$mode, &$status, &$ct, &$rawBuf, &$sseBuf, &$st, $stream, $emit_sse_headers) {
            if ($mode === '') {
                if ($status < 200 || $status >= 300) {
                    $mode = 'raw';
                } elseif (stripos($ct, 'text/event-stream') !== false) {
                    if ($stream) {
                        $mode = 'sse';
                        $emit_sse_headers();
                    } else {
                        $mode = 'agg';
                    }
                } else {
                    $mode = 'json';
                }
            }
            if ($mode === 'raw' || $mode === 'json') {
                $rawBuf .= $chunk;
                return strlen($chunk);
            }
            $sseBuf .= $chunk;
            while (($cut = strpos($sseBuf, "\n")) !== false) {
                $line = substr($sseBuf, 0, $cut + 1);
                $sseBuf = substr($sseBuf, $cut + 1);
                $outChunk = ky_ds_sse_line($line, $st);
                if ($outChunk !== '' && $mode === 'sse') {
                    echo $outChunk;
                    flush();
                }
            }
            return strlen($chunk);
        },
    ]);
    ky_curl_set_proxy($chh, $proxy);
    curl_exec($chh);
    $lastCurlErr = curl_error($chh);
    curl_close($chh);
    /* اتصال از این پروکسی برقرار نشد یا لیمیتِ نرخ (۴۲۹) خورد → پروکسیِ بعدی */
    if ($mode === '' && $moreProxy) continue;
    if (in_array($mode, ['raw', 'json'], true) && (int) $status === 429 && $moreProxy) continue;
    break;
    }
    ky_ds_delete_session($sid);

    if ($mode === '' || $mode === 'raw' || $mode === 'json') {
        $j = json_decode($rawBuf, true);
        if (is_array($j)) {
            $r = ['status' => $status, 'raw' => $rawBuf, 'json' => $j];
            return ky_ds_error_out($r);
        }
        if ($mode === '') {
            $via = ($proxy !== null) ? ' از طریقِ پروکسی' : '';
            $detail = ($lastCurlErr !== '') ? ' (' . ky_clip($lastCurlErr, 160) . ')' : '';
            return out(502, ['error' => ['message' => 'ارتباط با chat.deepseek.com' . $via . ' برقرار نشد.' . $detail]]);
        }
        $msg = trim(preg_replace('/\s+/', ' ', strip_tags($rawBuf)));
        return out(502, ['error' => ['message' => $msg !== '' ? ky_clip($msg, 200) : 'دیپسیک پاسخِ معتبر نداد (کد ' . $status . ').']]);
    }

    if ($mode === 'sse') {
        if ($sseBuf !== '') {
            $outChunk = ky_ds_sse_line($sseBuf, $st);
            $sseBuf = '';
            if ($outChunk !== '') { echo $outChunk; flush(); }
        }
        if (empty($st['done'])) {
            echo ky_sse_chunk(new stdClass(), 'stop');
            echo "data: [DONE]\n\n";
            flush();
        }
        exit;
    }

    /* mode === 'agg' */
    if ($sseBuf !== '') {
        ky_ds_sse_line($sseBuf, $st);
        $sseBuf = '';
    }
    if ($st['agg'] === '' && $st['error'] !== '') {
        return out(502, ['error' => ['message' => $st['error']]]);
    }
    ky_send_completion($st['agg'], $model);
}

function proxy_llm() {
    global $GROQ_KEY, $GROQ_URL, $AI_STYLE, $AI_MODEL, $DS_SESSION;

    if (!gate_open()) {
        return out(403, ['error' => ['message' => 'دروازه بسته است؛ اول از پنل وارد شو.']]);
    }
    $len = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
    if ($len <= 0 || $len > KY_GROQ_MAX_BODY) {
        return out(400, ['error' => ['message' => 'درخواست نامعتبر است.']]);
    }
    $raw = (string) file_get_contents('php://input');
    $payload = json_decode($raw, true);
    if (!is_array($payload) || !isset($payload['messages']) || !is_array($payload['messages'])) {
        return out(400, ['error' => ['message' => 'درخواست نامعتبر است.']]);
    }
    $stream = !empty($payload['stream']);
    /* تنظیماتِ ذخیره‌شده از پنلِ مدیریت (در صورت وجود) روی تنظیماتِ فایل/محیط اولویت دارد */
    $ky_ov = ai_overrides();
    if (isset($ky_ov['style'])) $AI_STYLE = $ky_ov['style'];
    if (isset($ky_ov['model'])) $AI_MODEL = $ky_ov['model'];
    if (isset($ky_ov['url'])) $GROQ_URL = $ky_ov['url'];
    if (isset($ky_ov['key'])) $GROQ_KEY = $ky_ov['key'];
    if (isset($ky_ov['session'])) $DS_SESSION = $ky_ov['session'];
    if ($AI_STYLE === 'deepseek') {
        proxy_deepseek($payload, $stream);
        exit;
    }
    if ($GROQ_KEY === '') {
        return out(503, ['error' => ['message' => 'کلیدِ مدل روی سرور تنظیم نشده است.']]);
    }
    $responses = ($AI_STYLE === 'responses');
    /* سبکِ ذخیره‌شده ممکن است با آدرسِ واقعی نخواند (مثلاً سبک=responses ولی
       آدرس chat/completions باشد)؛ آن‌وقت بدنه با قالبی می‌رود که سرویس
       نمی‌فهمد و «پاسخِ خالی» برمی‌گردد. این‌جا سبک را با آدرس هم‌تراز می‌کنیم. */
    if ($responses && stripos($GROQ_URL, '/chat/completions') !== false) {
        $responses = false;
    } elseif (!$responses && preg_match('#/responses/?$#i', $GROQ_URL)) {
        $responses = true;
    }
    $sendBody = $raw;
    if ($responses) {
        $sendBody = json_encode(ky_responses_body($payload), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($sendBody === false) {
            return out(400, ['error' => ['message' => 'درخواست نامعتبر است.']]);
        }
    } elseif ($AI_MODEL !== '' && (string) ($payload['model'] ?? '') !== $AI_MODEL) {
        /* مدلِ مؤثر (پنل > فایل/محیط) تعیین‌کننده است؛ صفحه‌ها ممکن است مدلِ پیش‌فرضِ قدیمی بفرستند */
        $payload['model'] = $AI_MODEL;
        $enc = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($enc !== false) $sendBody = $enc;
    }
    $headers = [
        'Authorization: Bearer ' . $GROQ_KEY,
        'Content-Type: application/json',
        'Accept: ' . (($stream || $responses) ? 'text/event-stream' : 'application/json'),
    ];
    if ($responses) {
        /* xingchiapi فقط درخواست‌هایی با هویتِ کلاینتِ Codex را می‌پذیرد */
        $headers[] = 'User-Agent: codex_cli_rs/1.0.0';
        $headers[] = 'originator: codex_cli_rs';
    }

    while (ob_get_level() > 0) {
        @ob_end_clean();
    }
    /* مدلِ استدلالی ممکن است پاسخ را آرام و تکه‌تکه بفرستد؛ محدودیتِ زمانِ اجرا را بردار */
    @set_time_limit(0);

    if (!function_exists('curl_init')) {
        return out(502, ['error' => ['message' => 'افزونهٔ curl روی هاست فعال نیست.']]);
    }

    $emit_sse_headers = function () use (&$status, &$ct, &$ra) {
        http_response_code($status >= 200 && $status < 300 ? 200 : 502);
        header('Content-Type: text/event-stream; charset=utf-8');
        header('Cache-Control: no-store');
        header('X-Accel-Buffering: no');
        if ($ra !== '') header('Retry-After: ' . $ra);
    };

    $proxies = ky_proxy_order();
    if (!$proxies) $proxies = [null];
    $passThrough = false;
    $lastCurlErr = '';
    foreach ($proxies as $pi => $proxy) {
    $moreProxy = $pi < count($proxies) - 1;
    $status = 0;
    $ct = 'application/json';
    $ra = '';
    $mode = '';          /* raw | sse | json */
    $rawBuf = '';        /* بدنهٔ خطا یا پاسخِ غیرِ استریمی */
    $sseBuf = '';
    $sseState = ['text' => false, 'done' => false, 'agg' => '', 'error' => ''];
    $passThrough = false;

    $ch = curl_init($GROQ_URL);
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => $sendBody,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_HEADER => false,
        CURLOPT_TIMEOUT => 300,
        CURLOPT_CONNECTTIMEOUT => 20,
        CURLOPT_HEADERFUNCTION => function ($ch, $line) use (&$status, &$ct, &$ra) {
            $t = trim($line);
            if (stripos($t, 'HTTP/') === 0) {
                $p = explode(' ', $t);
                $status = (int) ($p[1] ?? 0);
            } elseif (stripos($t, 'content-type:') === 0) {
                $ct = trim(substr($t, 13));
            } elseif (stripos($t, 'retry-after:') === 0) {
                $ra = trim(substr($t, 12));
            }
            return strlen($line);
        },
        CURLOPT_WRITEFUNCTION => function ($ch, $chunk) use (&$mode, &$passThrough, &$status, &$ct, &$ra, &$rawBuf, &$sseBuf, &$sseState, $stream, $responses, $emit_sse_headers) {
            if ($mode === '') {
                $ok = ($status >= 200 && $status < 400);
                if (!$ok) {
                    $mode = 'raw';
                } elseif (!$responses) {
                    if ($stream && stripos($ct, 'text/event-stream') === false) {
                        /* سرویس stream را نادیده گرفته و JSON یک‌جا فرستاده؛
                           بافر می‌کنیم و خودمان به شکلِ SSE تحویل می‌دهیم تا
                           مرورگر پاسخِ خالی نگیرد. */
                        $mode = 'json';
                    } else {
                        /* سبکِ chat: پاسخ دست‌نخورده رد می‌شود */
                        $mode = 'raw';
                        $passThrough = true;
                        http_response_code($status);
                        header('Content-Type: ' . ($ct !== '' ? $ct : 'application/octet-stream'));
                        header('Cache-Control: no-store');
                        header('X-Accel-Buffering: no');
                        if ($ra !== '') header('Retry-After: ' . $ra);
                    }
                } elseif (stripos($ct, 'text/event-stream') !== false) {
                    if ($stream) {
                        $mode = 'sse';
                        $emit_sse_headers();
                    } else {
                        $mode = 'agg';
                    }
                } else {
                    $mode = 'json';
                }
            }
            if ($mode === 'raw') {
                /* در سبکِ chatِ موفق هدرها فرستاده و چانک نوشته شده؛ بدنهٔ خطا
                   (برای امکانِ تلاش با پروکسیِ بعدی) در بافر می‌ماند */
                if ($passThrough) {
                    echo $chunk;
                    flush();
                } else {
                    $rawBuf .= $chunk;
                }
                return strlen($chunk);
            }
            if ($mode === 'sse' || $mode === 'agg') {
                $sseBuf .= $chunk;
                while (($cut = strpos($sseBuf, "\n")) !== false) {
                    $line = substr($sseBuf, 0, $cut + 1);
                    $sseBuf = substr($sseBuf, $cut + 1);
                    $outChunk = ky_responses_line($line, $sseState);
                    if ($outChunk !== '' && $mode === 'sse') {
                        echo $outChunk;
                        flush();
                    }
                }
                return strlen($chunk);
            }
            /* json */
            $rawBuf .= $chunk;
            return strlen($chunk);
        },
    ]);
    ky_curl_set_proxy($ch, $proxy);
    curl_exec($ch);
    $lastCurlErr = curl_error($ch);
    curl_close($ch);
    /* اتصال از این پروکسی برقرار نشد یا لیمیتِ نرخ (۴۲۹) خورد → پروکسیِ بعدی */
    if ($mode === '' && $moreProxy) continue;
    if ($mode === 'raw' && !$passThrough && (int) $status === 429 && $moreProxy) continue;
    break;
    }

    if ($mode === '') {
        if ($status >= 200 && $status < 400) {
            return out(502, ['error' => ['message' => 'سرویسِ مدل پاسخِ خالی داد (کد ' . $status . ').']]);
        }
        $via = ($proxy !== null) ? ' از طریقِ پروکسی' : '';
        $detail = ($lastCurlErr !== '') ? ' (' . ky_clip($lastCurlErr, 160) . ')' : '';
        return out(502, ['error' => ['message' => 'ارتباط با سرورِ مدل' . $via . ' برقرار نشد.' . $detail]]);
    }

    if ($mode === 'raw' && $passThrough) {
        exit;
    }

    if ($mode === 'raw') {
        /* خطای سرویسِ مدل: پاسخ را به JSONِ تمیزِ {error:{message}} تبدیل کن */
        $body = $rawBuf;
        $j = json_decode($body, true);
        if (is_array($j) && isset($j['error'])) {
            $send = $body;
        } else {
            $msg = ky_error_message($j);
            if ($msg === '') $msg = trim(preg_replace('/\s+/', ' ', strip_tags($body)));
            if ($msg === '') $msg = 'سرویسِ مدل درخواست را رد کرد (کد ' . $status . ').';
            $send = json_encode(['error' => ['message' => ky_clip($msg, 300)]], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        }
        http_response_code($status >= 400 ? $status : 502);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        if ($ra !== '') header('Retry-After: ' . $ra);
        echo $send;
        exit;
    }

    if ($mode === 'sse') {
        /* خطِ ناتمامِ باقی‌مانده در بافر */
        if ($sseBuf !== '') {
            $outChunk = ky_responses_line($sseBuf, $sseState);
            $sseBuf = '';
            if ($outChunk !== '') {
                echo $outChunk;
                flush();
            }
        }
        if (!$sseState['text'] && $sseState['agg'] === '' && $sseState['error'] === '') {
            /* سرویس استریم را باز کرد ولی هیچ متنی نفرستاد؛ به‌جای سکوت،
               پیامِ روشن بده تا کاربر بداند مشکل از تنظیماتِ مدل است. */
            echo ky_sse_chunk(['content' => 'مدل پاسخی نداد؛ تنظیماتِ هوش مصنوعی (سبک/آدرس/مدل) را در پنلِ مدیریت بررسی کن.']);
        }
        if (!$sseState['done']) {
            echo ky_sse_chunk(new stdClass(), 'stop');
            echo "data: [DONE]\n\n";
            flush();
        }
        exit;
    }

    if ($mode === 'agg') {
        /* کلاینت stream نخواسته بود؛ تکه‌های جمع‌شده را یک‌جا برگردان */
        if ($sseBuf !== '') {
            ky_responses_line($sseBuf, $sseState);
            $sseBuf = '';
        }
        if ($sseState['agg'] === '' && $sseState['error'] !== '') {
            return out(502, ['error' => ['message' => $sseState['error']]]);
        }
        ky_send_completion($sseState['agg']);
    }

    /* mode === 'json' */
    $j = json_decode($rawBuf, true);
    if (!is_array($j)) {
        return out(502, ['error' => ['message' => 'سرویسِ مدل پاسخِ معتبر نداد (کد ' . $status . ').']]);
    }
    if (isset($j['error']) || (isset($j['status']) && $j['status'] === 'failed')) {
        $msg = ky_error_message($j);
        if ($msg === '') $msg = 'سرویسِ مدل پاسخ ناموفق داد.';
        return out(502, ['error' => ['message' => $msg]]);
    }
    $text = ky_responses_text($j);
    if ($text === '' && isset($j['choices'][0]['message']['content']) && is_string($j['choices'][0]['message']['content'])) {
        /* سبکِ chat که stream را نادیده گرفته */
        $text = (string) $j['choices'][0]['message']['content'];
    }
    if ($stream) {
        if ($text === '') {
            return out(502, ['error' => ['message' => 'سرویسِ مدل پاسخِ خالی داد (کد ' . $status . ').']]);
        }
        /* کلاینت منتظرِ SSE است؛ پاسخِ یک‌جا را در قالبِ SSE بفرست */
        http_response_code(200);
        header('Content-Type: text/event-stream; charset=utf-8');
        header('Cache-Control: no-store');
        if ($text !== '') echo ky_sse_chunk(['content' => $text]);
        echo ky_sse_chunk(new stdClass(), 'stop');
        echo "data: [DONE]\n\n";
        exit;
    }
    ky_send_completion($text);
}

/* --------------------------------------------------- جست‌وجوی وب (گوگل) و صفحه
   /api/search: جست‌وجوی سمتِ سرور. اگر کلیدِ Serper (گوگلِ واقعی) تنظیم شده
   باشد از آن استفاده می‌شود؛ وگرنه از منابعِ در دسترسِ سرور: داک‌داک‌گو HTML،
   بینگ HTML و گوگل‌نیوز RSS (هر سه هم‌زمان با curl_multi).
   /api/page: خواندنِ متنِ یک صفحهٔ وب برای مدل (با محافظت در برابر SSRF). */
function ky_clean_text($value, $limit = 400) {
    $t = html_entity_decode((string) $value, ENT_QUOTES | ENT_HTML5, 'UTF-8');
    $t = preg_replace('#<[^>]+>#u', ' ', $t);
    $t = html_entity_decode((string) $t, ENT_QUOTES | ENT_HTML5, 'UTF-8');
    $t = trim((string) preg_replace('/\s+/u', ' ', (string) $t));
    return mb_substr($t, 0, $limit);
}

function ky_env_url($name, $default) {
    $v = getenv($name);
    return ($v !== false && trim((string) $v) !== '') ? trim((string) $v) : $default;
}

/* ------------------------------------------------------------- پروکسی‌های SOCKS5
   فهرستِ پروکسی‌ها از پنلِ مدیریت (proxy_socks5) یا kheradyar-config.php
   (socks5_proxy، رشته یا آرایه) / محیط (KY_SOCKS5_PROXY): هر خط/کاما یک پروکسی
   به شکل host:port یا user:pass@host:port (پیشوندِ socks5:// هم قبول است).
   همهٔ درخواست‌های خروجی — مدل، جست‌وجو، خواندنِ صفحه و آزمونِ اتصال — از
   پروکسی‌ها عبور می‌کنند و اگر یکی در اتصال یا با کدِ ۴۲۹/۴۰۳ شکست بخورد،
   پروکسیِ بعدی امتحان می‌شود. */
function ky_proxy_parse($raw) {
    $raw = trim((string) $raw);
    if ($raw === '') return null;
    $raw = preg_replace('#^socks5h?://#i', '', $raw);
    $user = ''; $pass = '';
    if (($at = strrpos($raw, '@')) !== false) {
        $auth = substr($raw, 0, $at);
        $raw = substr($raw, $at + 1);
        $parts = explode(':', $auth, 2);
        $user = $parts[0];
        $pass = $parts[1] ?? '';
        if ($user === '' || strlen($user) > 255 || strlen($pass) > 255) return null;
    }
    $pos = strrpos($raw, ':');
    if ($pos === false) return null;
    $host = trim(substr($raw, 0, $pos), '[]');
    $portStr = substr($raw, $pos + 1);
    if ($host === '' || !preg_match('/^\d{1,5}$/', $portStr)) return null;
    $port = (int) $portStr;
    if ($port < 1 || $port > 65535) return null;
    if (preg_match('/\s/', $host) || strpos($host, '/') !== false) return null;
    return ['host' => $host, 'port' => $port, 'user' => $user, 'pass' => $pass];
}

function ky_proxy_split($raw) {
    if (is_array($raw)) {
        $parts = [];
        foreach ($raw as $item) {
            foreach (preg_split('/[\r\n,;]+/', (string) $item) as $x) $parts[] = $x;
        }
        return $parts;
    }
    return preg_split('/[\r\n,;]+/', (string) $raw);
}

/* فهرستِ پروکسی‌های معتبر (بدونِ تکراری). $raw=null یعنی فهرستِ فعال. */
function ky_proxy_list($raw = null) {
    if ($raw === null) $raw = ky_proxy_active();
    $out = []; $seen = [];
    foreach (ky_proxy_split($raw) as $part) {
        $p = ky_proxy_parse($part);
        if (!$p) continue;
        $key = strtolower($p['host']) . ':' . $p['port'] . '|' . $p['user'] . '|' . $p['pass'];
        if (isset($seen[$key])) continue;
        $seen[$key] = 1;
        $out[] = $p;
    }
    return $out;
}

/* ترتیبِ امتحان: با چرخشِ نقطهٔ شروع تا بار بینِ پروکسی‌ها پخش شود. */
function ky_proxy_order($raw = null) {
    $list = ky_proxy_list($raw);
    $n = count($list);
    if ($n <= 1) return $list;
    static $rr = 0;
    $start = $rr % $n;
    $rr++;
    return array_merge(array_slice($list, $start), array_slice($list, 0, $start));
}

function ky_proxy_active() {
    global $SOCKS5_PROXY;
    static $cached = null;
    if ($cached !== null) return $cached;
    $raw = $SOCKS5_PROXY;
    try {
        $ov = ai_overrides();
        if (!empty($ov['proxy'])) $raw = $ov['proxy'];
    } catch (Throwable $e) {
    }
    if (is_array($raw)) $raw = implode("\n", array_map('strval', $raw));
    $cached = (string) $raw;
    return $cached;
}

/* آزمونِ مستقیمِ پروکسی‌ها از سمتِ سرور: هر پروکسی به یک نشانیِ سبکِ بیرونی وصل
   می‌شود تا معلوم شود از هاست کار می‌کند یا نه و IPِ خروجی چیست.
   $raw=null یعنی فهرستِ فعال. */
function admin_proxy_test($raw = null) {
    if (!function_exists('curl_init')) return ['ok' => false, 'error' => 'افزونهٔ curl روی هاست فعال نیست.'];
    if ($raw === null) $raw = ky_proxy_active();
    $list = ky_proxy_list($raw);
    if (!$list) return ['ok' => false, 'error' => 'هیچ پروکسیِ معتبری تنظیم نشده است؛ اول پروکسی را ذخیره کن.'];
    $url = ky_env_url('KY_PROXY_TEST_URL', 'https://api.ipify.org?format=json');
    @set_time_limit(120);
    $test = array_slice($list, 0, 5);
    $results = [];
    foreach ($test as $i => $p) {
        $single = ($p['user'] !== '' ? $p['user'] . ':' . $p['pass'] . '@' : '')
            . (strpos($p['host'], ':') !== false ? '[' . $p['host'] . ']' : $p['host']) . ':' . $p['port'];
        $t0 = microtime(true);
        $r = ky_curl_fetch($url, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 12,
            CURLOPT_CONNECTTIMEOUT => 8,
            CURLOPT_HTTPHEADER => ['Accept: application/json,text/plain,*/*', 'User-Agent: kheradyar-proxy-test'],
        ], [], $single);
        $ms = (int) round((microtime(true) - $t0) * 1000);
        $body = $r['body'];
        $code = (int) $r['code'];
        $connected = ($body !== false && $code > 0);
        $ip = '';
        if ($connected) {
            $j = json_decode((string) $body, true);
            if (is_array($j) && !empty($j['ip'])) $ip = (string) $j['ip'];
            elseif (preg_match('/^\s*([0-9a-fA-F.:]{3,45})\s*$/', (string) $body, $m)) $ip = $m[1];
        }
        $results[] = [
            'index' => $i + 1,
            'proxy' => ky_proxy_label($p),
            'ok' => $connected,
            'status' => $code,
            'ms' => $ms,
            'ip' => $ip,
            'error' => $connected ? '' : ($r['err'] !== '' ? $r['err'] : 'پاسخی دریافت نشد.'),
        ];
    }
    $allOk = true;
    foreach ($results as $x) if (!$x['ok']) $allOk = false;
    return ['ok' => true, 'all_ok' => $allOk, 'url' => $url, 'count' => count($list), 'tested' => count($results), 'results' => $results];
}

/* برچسبِ خوانا برای یک پروکسی (نامِ کاربری ماسک می‌شود، میزبان و درگاه می‌مانند) */
function ky_proxy_label($p) {
    if (!$p) return '';
    $host = (strpos($p['host'], ':') !== false) ? '[' . $p['host'] . ']' : $p['host'];
    return ($p['user'] !== '' ? ai_mask($p['user']) . '@' : '') . $host . ':' . $p['port'];
}

/* تنظیمِ یک پروکسیِ SOCKS5 روی هندلِ curl. */
function ky_curl_set_proxy($ch, $p) {
    if (!$p) return false;
    $host = (strpos($p['host'], ':') !== false && $p['host'][0] !== '[') ? '[' . $p['host'] . ']' : $p['host'];
    curl_setopt($ch, CURLOPT_PROXY, $host . ':' . $p['port']);
    curl_setopt($ch, CURLOPT_PROXYTYPE, defined('CURLPROXY_SOCKS5_HOSTNAME') ? CURLPROXY_SOCKS5_HOSTNAME : CURLPROXY_SOCKS5);
    curl_setopt($ch, CURLOPT_NOPROXY, '');
    if ($p['user'] !== '') curl_setopt($ch, CURLOPT_PROXYUSERPWD, $p['user'] . ':' . $p['pass']);
    return true;
}

/* تنظیمِ اولین پروکسیِ فهرست روی هندل (برای سازگاری). $raw=null یعنی فهرستِ فعال. */
function ky_curl_proxy($ch, $raw = null) {
    $order = ky_proxy_order($raw);
    return ky_curl_set_proxy($ch, $order ? $order[0] : null);
}

/* اجرای یک درخواستِ curl با چرخشِ پروکسی‌ها: اگر پروکسی‌ای در اتصال یا با
   کدِ ۴۲۹/۴۰۳ شکست بخورد، پروکسیِ بعدی امتحان می‌شود.
   $opts آرایهٔ گزینه‌های curl؛ خروجی: ['body'=>string|false, 'code'=>int,
   'err'=>string, 'header_size'=>int, 'proxy'=>array|null]. */
function ky_curl_fetch($url, $opts, $retryStatuses = [429], $proxyRaw = null) {
    $order = ky_proxy_order($proxyRaw);
    if (!$order) $order = [null];
    $last = ['body' => false, 'code' => 0, 'err' => '', 'header_size' => 0, 'proxy' => null];
    $total = count($order);
    foreach ($order as $i => $p) {
        $more = $i < $total - 1;
        $ch = curl_init($url);
        curl_setopt_array($ch, $opts);
        ky_curl_set_proxy($ch, $p);
        $body = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $hsize = (int) curl_getinfo($ch, CURLINFO_HEADER_SIZE);
        $err = curl_error($ch);
        curl_close($ch);
        $last = ['body' => $body, 'code' => $code, 'err' => $err, 'header_size' => $hsize, 'proxy' => $p];
        if ($body === false) {
            if ($more) continue;
            return $last;
        }
        if ($more && in_array($code, $retryStatuses, true)) continue;
        return $last;
    }
    return $last;
}

function ky_http_multi($urls, $timeout = 6) {
    $out = [];
    if (!function_exists('curl_multi_init')) {
        foreach ($urls as $k => $url) $out[$k] = ky_http_get($url, $timeout);
        return $out;
    }
    $order = ky_proxy_order();
    $mh = curl_multi_init();
    $handles = [];
    $i = 0;
    foreach ($urls as $k => $url) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS => 3,
            CURLOPT_TIMEOUT => $timeout,
            CURLOPT_CONNECTTIMEOUT => 4,
            CURLOPT_ENCODING => '',
            CURLOPT_USERAGENT => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
            CURLOPT_HTTPHEADER => [
                'Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                'Accept-Language: fa-IR,fa;q=0.9,en;q=0.8',
            ],
        ]);
        if ($order) ky_curl_set_proxy($ch, $order[$i % count($order)]);
        $i++;
        curl_multi_add_handle($mh, $ch);
        $handles[$k] = $ch;
    }
    $running = null;
    do {
        curl_multi_exec($mh, $running);
        if ($running) curl_multi_select($mh, 0.2);
    } while ($running);
    foreach ($handles as $k => $ch) {
        $body = curl_multi_getcontent($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $out[$k] = ($body !== null && $code >= 200 && $code < 300) ? (string) $body : null;
        curl_multi_remove_handle($mh, $ch);
        curl_close($ch);
    }
    curl_multi_close($mh);
    /* منبعی که با پروکسیِ خودش شکست خورد (یا ۴۲۹/۴۰۳ گرفت) با بقیهٔ پروکسی‌ها دوباره امتحان می‌شود */
    foreach ($urls as $k => $url) {
        if ($out[$k] === null) $out[$k] = ky_http_get($url, $timeout);
    }
    return $out;
}

function ky_http_get($url, $timeout = 6) {
    if (!function_exists('curl_init')) return null;
    $r = ky_curl_fetch($url, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_MAXREDIRS => 3,
        CURLOPT_TIMEOUT => $timeout,
        CURLOPT_CONNECTTIMEOUT => 4,
        CURLOPT_ENCODING => '',
        CURLOPT_USERAGENT => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
        CURLOPT_HTTPHEADER => [
            'Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language: fa-IR,fa;q=0.9,en;q=0.8',
        ],
    ], [429, 403]);
    $body = $r['body'];
    $code = $r['code'];
    return ($body !== false && $code >= 200 && $code < 300) ? (string) $body : null;
}

function ky_serper_search($key, $q, $limit) {
    if (!function_exists('curl_init')) return [];
    $r = ky_curl_fetch(ky_env_url('KY_SEARCH_SERPER_URL', 'https://google.serper.dev/search'), [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode(['q' => $q, 'hl' => 'fa', 'gl' => 'ir', 'num' => $limit], JSON_UNESCAPED_UNICODE),
        CURLOPT_HTTPHEADER => ['X-API-KEY: ' . $key, 'Content-Type: application/json', 'Accept: application/json'],
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 8,
        CURLOPT_CONNECTTIMEOUT => 4,
    ], [429, 403]);
    $res = $r['body'];
    $code = $r['code'];
    if ($res === false || $code < 200 || $code >= 300) return [];
    $j = json_decode((string) $res, true);
    $out = [];
    foreach (array_slice(is_array($j) && isset($j['organic']) && is_array($j['organic']) ? $j['organic'] : [], 0, $limit) as $item) {
        if (!is_array($item) || empty($item['link'])) continue;
        $out[] = [
            'title' => ky_clean_text($item['title'] ?? '', 200) ?: (string) $item['link'],
            'url' => (string) $item['link'],
            'snippet' => ky_clean_text($item['snippet'] ?? ($item['description'] ?? ''), 260),
            'source' => 'google',
        ];
    }
    return $out;
}

function ky_decode_ddg_url($href) {
    $href = trim(html_entity_decode((string) $href, ENT_QUOTES | ENT_HTML5, 'UTF-8'));
    if ($href === '') return '';
    if (strpos($href, '//') === 0) $href = 'https:' . $href;
    $p = parse_url($href);
    $host = strtolower((string) ($p['host'] ?? ''));
    if ($host !== '' && preg_match('/(^|\.)duckduckgo\.com$/', $host)) {
        parse_str((string) ($p['query'] ?? ''), $qs);
        return isset($qs['uddg']) ? (string) $qs['uddg'] : '';
    }
    return preg_match('#^https?://#i', $href) ? $href : '';
}

function ky_ddg_search($q, $limit, $html = null) {
    if ($html === null) {
        $html = ky_http_get(ky_env_url('KY_SEARCH_DDG_URL', 'https://html.duckduckgo.com/html/')
            . '?q=' . rawurlencode($q) . '&kl=ir-fa', 6);
    }
    if ($html === null || $html === '') return [];
    $anchors = [];
    if (preg_match_all('#<a\b([^>]*)>(.*?)</a>#si', $html, $mm, PREG_OFFSET_CAPTURE)) {
        foreach ($mm[0] as $i => $whole) {
            $attrs = $mm[1][$i][0];
            $inner = $mm[2][$i][0];
            $cls = preg_match('#class="([^"]*)"#i', $attrs, $cm) ? $cm[1] : '';
            $href = preg_match('#href="([^"]*)"#i', $attrs, $hm) ? $hm[1] : '';
            $anchors[] = [
                'start' => $whole[1], 'end' => $whole[1] + strlen($whole[0]),
                'classes' => $cls, 'href' => $href, 'text' => ky_clean_text($inner, 260),
            ];
        }
    }
    $snippets = array_values(array_filter($anchors, function ($a) { return strpos($a['classes'], 'result__snippet') !== false; }));
    $out = [];
    foreach ($anchors as $a) {
        if (strpos($a['classes'], 'result__a') === false) continue;
        $target = ky_decode_ddg_url($a['href']);
        if ($target === '') continue;
        $snippet = '';
        foreach ($snippets as $s) {
            if ($s['start'] >= $a['end']) { $snippet = $s['text']; break; }
        }
        $out[] = ['title' => $a['text'] !== '' ? $a['text'] : $target, 'url' => $target, 'snippet' => $snippet, 'source' => 'duckduckgo'];
        if (count($out) >= $limit) break;
    }
    return $out;
}

function ky_decode_bing_url($href) {
    $href = trim(html_entity_decode((string) $href, ENT_QUOTES | ENT_HTML5, 'UTF-8'));
    if ($href === '') return '';
    if (strpos($href, '//') === 0) $href = 'https:' . $href;
    if (strpos($href, 'bing.com/ck/a') !== false) {
        $p = parse_url($href);
        parse_str((string) ($p['query'] ?? ''), $qs);
        $u = (string) ($qs['u'] ?? '');
        if (strpos($u, 'a1') === 0) {
            $raw = substr($u, 2);
            $raw = strtr($raw, '-_', '+/');
            $raw .= str_repeat('=', (4 - strlen($raw) % 4) % 4);
            $dec = base64_decode($raw, true);
            if ($dec !== false && preg_match('#^https?://#i', $dec)) return $dec;
        }
        return '';
    }
    return preg_match('#^https?://#i', $href) ? $href : '';
}

function ky_bing_search($q, $limit, $html = null) {
    if ($html === null) {
        $html = ky_http_get(ky_env_url('KY_SEARCH_BING_URL', 'https://www.bing.com/search')
            . '?q=' . rawurlencode($q) . '&setlang=fa&cc=IR', 6);
    }
    if ($html === null || $html === '') return [];
    $out = [];
    if (!preg_match_all('#<li class="b_algo".*?</li>#si', $html, $mm)) return [];
    foreach ($mm[0] as $block) {
        if (!preg_match('#<h2[^>]*>\s*<a\b([^>]*)>(.*?)</a>#si', $block, $hm)) continue;
        $href = preg_match('#href="([^"]*)"#i', $hm[1], $h2) ? $h2[1] : '';
        $target = ky_decode_bing_url($href);
        if ($target === '') continue;
        $title = ky_clean_text($hm[2], 200);
        $snippet = preg_match('#<p[^>]*>(.*?)</p>#si', $block, $pm) ? ky_clean_text($pm[1], 260) : '';
        $out[] = ['title' => $title !== '' ? $title : $target, 'url' => $target, 'snippet' => $snippet, 'source' => 'bing'];
        if (count($out) >= $limit) break;
    }
    return $out;
}

function ky_search_web($q, $limit = 6) {
    global $SERPER_KEY;
    $key = $SERPER_KEY;
    try {
        $ov = ai_overrides();
        if (!empty($ov['search'])) $key = (string) $ov['search'];
    } catch (Throwable $e) {
    }
    if ($key !== '') {
        $res = ky_serper_search($key, $q, $limit);
        if ($res) return ['ok' => true, 'engine' => 'google', 'results' => array_slice($res, 0, $limit)];
    }
    $urls = [
        'duckduckgo' => ky_env_url('KY_SEARCH_DDG_URL', 'https://html.duckduckgo.com/html/') . '?q=' . rawurlencode($q) . '&kl=ir-fa',
        'bing' => ky_env_url('KY_SEARCH_BING_URL', 'https://www.bing.com/search') . '?q=' . rawurlencode($q) . '&setlang=fa&cc=IR',
        'google-news' => ky_env_url('KY_SEARCH_NEWS_URL', 'https://news.google.com/rss/search') . '?q=' . rawurlencode($q) . '&hl=fa&gl=IR&ceid=IR:fa',
    ];
    $pages = ky_http_multi($urls, 6);
    $lists = [
        'duckduckgo' => ky_ddg_search($q, $limit, $pages['duckduckgo'] ?? ''),
        'bing' => ky_bing_search($q, $limit, $pages['bing'] ?? ''),
        'google-news' => ky_google_news_search_parse($pages['google-news'] ?? '', $limit),
    ];
    $results = [];
    $seen = [];
    $engines = [];
    foreach (['duckduckgo', 'bing', 'google-news'] as $name) {
        $added = false;
        foreach ($lists[$name] as $item) {
            $u = (string) ($item['url'] ?? '');
            if ($u === '' || isset($seen[$u])) continue;
            $seen[$u] = true;
            $results[] = $item;
            $added = true;
            if (count($results) >= $limit) break;
        }
        if ($added) $engines[] = $name;
    }
    return ['ok' => true, 'engine' => $engines ? implode('+', $engines) : 'none', 'results' => array_slice($results, 0, $limit)];
}

function ky_google_news_search_parse($xml, $limit) {
    if ($xml === null || $xml === '') return [];
    $out = [];
    if (!preg_match_all('#<item\b[^>]*>(.*?)</item>#si', $xml, $mm)) return [];
    foreach ($mm[1] as $block) {
        $pick = function ($tag) use ($block) {
            if (!preg_match('#<' . $tag . '\b[^>]*>(.*?)</' . $tag . '>#si', $block, $m)) return '';
            $v = trim($m[1]);
            if (preg_match('#^<!\[CDATA\[(.*?)\]\]>$#s', $v, $c)) $v = trim($c[1]);
            return $v;
        };
        $title = ky_clean_text($pick('title'), 200);
        $link = $pick('link');
        if ($title === '' || $link === '') continue;
        $src = ky_clean_text($pick('source'), 60);
        $desc = ky_clean_text($pick('description'), 240);
        if ($src !== '' && mb_strpos($desc, $src) === false) $desc = trim($desc . ' (' . $src . ')');
        $out[] = ['title' => $title, 'url' => $link, 'snippet' => $desc, 'source' => 'google-news'];
        if (count($out) >= $limit) break;
    }
    return $out;
}

function ky_resolve_url($base, $loc) {
    $loc = trim((string) $loc);
    if ($loc === '') return $base;
    if (preg_match('#^https?://#i', $loc)) return $loc;
    $b = parse_url($base);
    $scheme = $b['scheme'] ?? 'https';
    $host = $b['host'] ?? '';
    $port = isset($b['port']) ? ':' . $b['port'] : '';
    if (strpos($loc, '//') === 0) return $scheme . ':' . $loc;
    if ($loc[0] === '/') return $scheme . '://' . $host . $port . $loc;
    $path = $b['path'] ?? '/';
    $pos = strrpos($path, '/');
    $dir = $pos === false ? '/' : substr($path, 0, $pos + 1);
    return $scheme . '://' . $host . $port . $dir . $loc;
}

function ky_url_allowed($url) {
    $p = parse_url($url);
    if (!is_array($p) || empty($p['scheme']) || empty($p['host'])) return false;
    if (!in_array(strtolower($p['scheme']), ['http', 'https'], true)) return false;
    if (getenv('KY_ALLOW_LOCAL_FETCH') === '1') return true;
    $host = $p['host'];
    $ips = [];
    if (filter_var($host, FILTER_VALIDATE_IP)) {
        $ips[] = $host;
    } else {
        $ips = gethostbynamel($host) ?: [];
    }
    if (!$ips) return false;
    foreach ($ips as $ip) {
        if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false) return false;
    }
    return true;
}

function ky_html_to_text($html) {
    $s = (string) $html;
    $s = preg_replace('#<(script|style|noscript|svg|template|iframe)\b[^>]*>.*?</\1>#si', ' ', $s);
    $s = preg_replace('#<br\s*/?>#i', "\n", $s);
    $s = preg_replace('#</(p|div|li|h[1-6]|tr|blockquote|section|article|header|footer|dd|dt|pre)\s*>#i', "\n", $s);
    $s = preg_replace('#<[^>]+>#', ' ', $s);
    $s = html_entity_decode((string) $s, ENT_QUOTES | ENT_HTML5, 'UTF-8');
    $s = preg_replace('/[ \t\x{00a0}]+/u', ' ', $s);
    $s = preg_replace('/ *\n */', "\n", $s);
    $s = preg_replace('/\n{3,}/', "\n\n", $s);
    return trim((string) $s);
}

function ky_fetch_page($url) {
    $current = trim((string) $url);
    if ($current === '' || strlen($current) > 1000) throw new InvalidArgumentException('نشانیِ صفحه معتبر نیست.');
    if (!function_exists('curl_init')) throw new RuntimeException('افزونهٔ curl روی هاست فعال نیست.');
    for ($hop = 0; $hop < 4; $hop++) {
        if (!ky_url_allowed($current)) throw new InvalidArgumentException('نشانیِ صفحه مجاز نیست.');
        $r = ky_curl_fetch($current, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HEADER => true,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_TIMEOUT => 8,
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_ENCODING => '',
            CURLOPT_USERAGENT => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
            CURLOPT_HTTPHEADER => [
                'Accept: text/html,application/xhtml+xml,text/plain;q=0.8,*/*;q=0.5',
                'Accept-Language: fa-IR,fa;q=0.9,en;q=0.8',
            ],
            CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
        ], [429, 403]);
        $resp = $r['body'];
        $code = $r['code'];
        $hsize = $r['header_size'];
        if ($resp === false) throw new RuntimeException('خواندنِ صفحه ممکن نشد.');
        $head = substr((string) $resp, 0, $hsize);
        $body = substr((string) $resp, $hsize);
        if (in_array($code, [301, 302, 303, 307, 308], true) && preg_match('/^Location:\s*(.+)$/mi', $head, $lm)) {
            $current = ky_resolve_url($current, trim($lm[1]));
            continue;
        }
        if ($code < 200 || $code >= 300) throw new RuntimeException('خواندنِ صفحه ممکن نشد (کد ' . $code . ').');
        $ctype = preg_match('/^Content-Type:\s*([^\r\n]+)/mi', $head, $cm) ? strtolower(trim($cm[1])) : '';
        if (strpos($ctype, 'text/html') === false && strpos($ctype, 'application/xhtml') === false && strpos($ctype, 'text/plain') === false) {
            throw new RuntimeException('این نشانی صفحهٔ متنی نیست.');
        }
        if (preg_match('/charset=([\w-]+)/i', $ctype, $chm) && strtolower($chm[1]) !== 'utf-8') {
            $conv = @mb_convert_encoding($body, 'UTF-8', $chm[1]);
            if ($conv !== false) $body = $conv;
        }
        $title = preg_match('#<title[^>]*>(.*?)</title>#si', $body, $tm) ? ky_clean_text($tm[1], 200) : '';
        $text = ky_html_to_text($body);
        if (mb_strlen($text) < 40) throw new RuntimeException('این صفحه متنی برای خواندن نداشت.');
        if ($title === '') {
            $p = parse_url($current);
            $title = (string) ($p['host'] ?? '');
        }
        return ['ok' => true, 'url' => $current, 'title' => $title, 'text' => mb_substr($text, 0, 6000)];
    }
    throw new RuntimeException('تعدادِ تغییرمسیرها زیاد بود.');
}

function handle_search() {
    if (!gate_open()) return out(403, ['error' => 'دروازه بسته است؛ اول از پنل وارد شو.']);
    if (!origin_ok()) return out(403, ['error' => 'مبدأِ درخواست مجاز نیست.']);
    $len = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
    if ($len <= 0 || $len > 4096) return out(400, ['error' => 'درخواست نامعتبر است.']);
    $data = json_decode((string) file_get_contents('php://input'), true);
    if (!is_array($data)) return out(400, ['error' => 'درخواست نامعتبر است.']);
    $q = mb_substr(trim((string) ($data['q'] ?? '')), 0, 300);
    if ($q === '') return out(400, ['error' => 'عبارتِ جست‌وجو خالی است.']);
    $n = isset($data['n']) ? (int) $data['n'] : 6;
    $n = max(1, min(10, $n));
    try {
        $result = ky_search_web($q, $n);
    } catch (Throwable $e) {
        $result = ['ok' => true, 'engine' => 'none', 'results' => []];
    }
    return out(200, $result);
}

function handle_page() {
    if (!gate_open()) return out(403, ['error' => 'دروازه بسته است؛ اول از پنل وارد شو.']);
    if (!origin_ok()) return out(403, ['error' => 'مبدأِ درخواست مجاز نیست.']);
    $len = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
    if ($len <= 0 || $len > 4096) return out(400, ['error' => 'درخواست نامعتبر است.']);
    $data = json_decode((string) file_get_contents('php://input'), true);
    if (!is_array($data)) return out(400, ['error' => 'درخواست نامعتبر است.']);
    $url = isset($data['url']) && is_string($data['url']) ? trim($data['url']) : '';
    if ($url === '') return out(400, ['error' => 'نشانیِ صفحه معتبر نیست.']);
    try {
        return out(200, ky_fetch_page($url));
    } catch (InvalidArgumentException $e) {
        return out(400, ['error' => $e->getMessage()]);
    } catch (Throwable $e) {
        return out(502, ['error' => $e->getMessage()]);
    }
}

/* ------------------------------------------------------------- شعر (Serper) */
function handle_poetry() {
    global $SERPER_KEY;
    $links = [];
    if ($SERPER_KEY !== '' && function_exists('curl_init')) {
        $len = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
        if ($len <= 0 || $len > 2048) {
            http_response_code(400);
            exit;
        }
        try {
            $in = json_decode((string) file_get_contents('php://input'), true);
            $term = mb_substr((string) ($in['q'] ?? ''), 0, 180);
            $r = ky_curl_fetch('https://google.serper.dev/search', [
                CURLOPT_POST => true,
                CURLOPT_POSTFIELDS => json_encode(['q' => 'site:ganjoor.net ' . $term, 'hl' => 'fa', 'num' => 5]),
                CURLOPT_HTTPHEADER => ['X-API-KEY: ' . $SERPER_KEY, 'Content-Type: application/json'],
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_TIMEOUT => 5,
            ], [429, 403]);
            $res = $r['body'];
            $j = json_decode((string) $res, true);
            foreach (array_slice(is_array($j) && isset($j['organic']) ? $j['organic'] : [], 0, 5) as $item) {
                if (!empty($item['link'])) $links[] = (string) $item['link'];
            }
        } catch (Throwable $e) {
            $links = [];
        }
    }
    http_response_code(200);
    header('Content-Type: application/json');
    header('Access-Control-Allow-Origin: *');
    echo json_encode($links, JSON_UNESCAPED_SLASHES);
    exit;
}

/* ------------------------------------------------------------- حساب‌ها */
class AccountError extends RuntimeException {}

function tx_begin($pdo) {
    global $DB_DRIVER;
    if ($DB_DRIVER === 'mysql') $pdo->beginTransaction();
    else $pdo->exec('BEGIN IMMEDIATE');
}

function tx_commit($pdo) {
    global $DB_DRIVER;
    if ($DB_DRIVER === 'mysql') $pdo->commit();
    else $pdo->exec('COMMIT');
}

function tx_rollback($pdo) {
    global $DB_DRIVER;
    if ($DB_DRIVER === 'mysql') {
        if ($pdo->inTransaction()) $pdo->rollBack();
    } else {
        $pdo->exec('ROLLBACK');
    }
}

function insert_ignore() {
    global $DB_DRIVER;
    return $DB_DRIVER === 'mysql' ? 'INSERT IGNORE' : 'INSERT OR IGNORE';
}

function db_schema($pdo) {
    global $DB_DRIVER;
    if ($DB_DRIVER === 'mysql') {
        $opts = ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
        $pdo->exec('CREATE TABLE IF NOT EXISTS users(
            id VARCHAR(32) NOT NULL PRIMARY KEY,
            identity VARCHAR(254) NOT NULL UNIQUE,
            name VARCHAR(100) NOT NULL,
            salt VARBINARY(16) NOT NULL,
            digest VARCHAR(255) NOT NULL,
            created BIGINT NOT NULL)' . $opts);
        $pdo->exec('CREATE TABLE IF NOT EXISTS sessions(
            token CHAR(64) NOT NULL PRIMARY KEY,
            uid VARCHAR(32) NULL,
            expires BIGINT NOT NULL,
            KEY sessions_uid (uid),
            CONSTRAINT fk_sessions_uid FOREIGN KEY (uid) REFERENCES users(id) ON DELETE CASCADE)' . $opts);
        $pdo->exec("CREATE TABLE IF NOT EXISTS subscriptions(
            uid VARCHAR(32) NOT NULL PRIMARY KEY,
            plan ENUM('free','plus') NOT NULL DEFAULT 'free',
            started BIGINT NULL,
            ends BIGINT NULL,
            cancelled BIGINT NULL,
            CONSTRAINT fk_subs_uid FOREIGN KEY (uid) REFERENCES users(id) ON DELETE CASCADE)" . $opts);
        $pdo->exec('CREATE TABLE IF NOT EXISTS progress(
            uid VARCHAR(32) NOT NULL,
            kind VARCHAR(64) NOT NULL,
            content MEDIUMTEXT NOT NULL,
            revision INT NOT NULL DEFAULT 0,
            PRIMARY KEY (uid, kind),
            CONSTRAINT fk_prog_uid FOREIGN KEY (uid) REFERENCES users(id) ON DELETE CASCADE)' . $opts);
        $pdo->exec('CREATE TABLE IF NOT EXISTS results(
            uid VARCHAR(32) NOT NULL,
            stamp BIGINT NOT NULL,
            pct DOUBLE NOT NULL,
            PRIMARY KEY (uid, stamp),
            CONSTRAINT fk_res_uid FOREIGN KEY (uid) REFERENCES users(id) ON DELETE CASCADE)' . $opts);
        $pdo->exec('CREATE TABLE IF NOT EXISTS settings(
            k VARCHAR(64) NOT NULL PRIMARY KEY,
            v MEDIUMTEXT NOT NULL)' . $opts);
        return;
    }
    $pdo->exec('CREATE TABLE IF NOT EXISTS users(
        id TEXT PRIMARY KEY, identity TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
        salt BLOB NOT NULL, digest BLOB NOT NULL, created INTEGER NOT NULL)');
    $pdo->exec('CREATE TABLE IF NOT EXISTS sessions(
        token BLOB PRIMARY KEY, uid TEXT REFERENCES users(id) ON DELETE CASCADE, expires INTEGER)');
    $pdo->exec("CREATE TABLE IF NOT EXISTS subscriptions(
        uid TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        plan TEXT CHECK(plan IN ('free','plus')), started INTEGER, ends INTEGER, cancelled INTEGER)");
    $pdo->exec('CREATE TABLE IF NOT EXISTS progress(
        uid TEXT REFERENCES users(id) ON DELETE CASCADE, kind TEXT, content TEXT,
        revision INTEGER, PRIMARY KEY(uid, kind))');
    $pdo->exec('CREATE TABLE IF NOT EXISTS results(
        uid TEXT REFERENCES users(id) ON DELETE CASCADE, stamp INTEGER, pct REAL,
        PRIMARY KEY(uid, stamp))');
    $pdo->exec('CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT NOT NULL)');
}

/* اتصال به MySQL/MariaDB (دیتابیسِ cPanel). در cPanel نامِ کاملِ پایگاه‌داده و
   کاربر با پیشوندِ نامِ حساب ساخته می‌شود (مثل arymk13_kheradya_database)؛ اگر
   تنظیمات نامِ کوتاه بدهد، هر دو حالت (کوتاه و پیشونددار) امتحان می‌شود. */
function db_mysql() {
    global $DB_HOST, $DB_PORT, $DB_NAME, $DB_USER, $DB_PASS;
    if (!in_array('mysql', PDO::getAvailableDrivers(), true)) {
        throw new RuntimeException('db: افزونهٔ pdo_mysql روی هاست فعال نیست (MultiPHP Manager → Extensions).');
    }
    if ($DB_NAME === '' || $DB_USER === '') {
        throw new RuntimeException('db: نام یا کاربرِ پایگاه‌داده در kheradyar-config.php تنظیم نشده است.');
    }

    $acct = '';
    $docroot = str_replace('\\', '/', (string) ($_SERVER['DOCUMENT_ROOT'] ?? ''));
    if (preg_match('#^/home/([^/]+)/#', rtrim($docroot, '/') . '/', $m)) $acct = $m[1];

    $names = [$DB_NAME];
    $users = [$DB_USER];
    if ($acct !== '') {
        $pn = $acct . '_' . $DB_NAME;
        if (!in_array($pn, $names, true)) $names[] = $pn;
        $pu = $acct . '_' . $DB_USER;
        if (!in_array($pu, $users, true)) $users[] = $pu;
    }

    $last = '';
    foreach ($names as $n) {
        foreach ($users as $u) {
            try {
                $dsn = 'mysql:host=' . $DB_HOST . ($DB_PORT ? ';port=' . $DB_PORT : '') . ';dbname=' . $n . ';charset=utf8mb4';
                $pdo = new PDO($dsn, $u, $DB_PASS, [
                    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                    PDO::ATTR_EMULATE_PREPARES => false,
                    PDO::ATTR_TIMEOUT => 5,
                ]);
                db_schema($pdo);
                return $pdo;
            } catch (PDOException $e) {
                $last = $e->getMessage();
            }
        }
    }
    throw new RuntimeException('db: mysql connection failed: ' . $last);
}

function db() {
    global $DB_DRIVER, $DB_PATH;
    static $pdo = null;
    if ($pdo instanceof PDO) return $pdo;
    if (!class_exists('PDO')) throw new RuntimeException('db: PDO در دسترس نیست.');

    if ($DB_DRIVER === 'mysql') {
        $pdo = db_mysql();
        return $pdo;
    }

    if (!in_array('sqlite', PDO::getAvailableDrivers(), true)) {
        throw new RuntimeException('db: افزونهٔ pdo_sqlite در دسترس نیست.');
    }
    $dir = dirname($DB_PATH);
    if (!is_dir($dir)) {
        @mkdir($dir, 0700, true);
    }
    if (!is_dir($dir) || !is_writable($dir)) {
        $alt = rtrim(sys_get_temp_dir(), '/\\') . '/kheradyar-data';
        if (!is_dir($alt)) {
            @mkdir($alt, 0700, true);
        }
        if (is_dir($alt) && is_writable($alt)) {
            $DB_PATH = $alt . '/kheradyar.sqlite3';
        }
    }
    $pdo = new PDO('sqlite:' . $DB_PATH, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $pdo->exec('PRAGMA busy_timeout=5000');
    $pdo->exec('PRAGMA journal_mode=WAL');
    $pdo->exec('PRAGMA foreign_keys=ON');
    db_schema($pdo);
    return $pdo;
}

function normalize_identity($ident) {
    $ident = strtolower(trim((string) $ident));
    $ident = strtr($ident, [
        '۰' => '0', '۱' => '1', '۲' => '2', '۳' => '3', '۴' => '4',
        '۵' => '5', '۶' => '6', '۷' => '7', '۸' => '8', '۹' => '9',
        '٠' => '0', '١' => '1', '٢' => '2', '٣' => '3', '٤' => '4',
        '٥' => '5', '٦' => '6', '٧' => '7', '٨' => '8', '٩' => '9',
    ]);
    if (strpos($ident, '@') === false) {
        $ident = preg_replace('/[\s()\-]/', '', $ident);
        $ident = preg_replace('/^(?:\+98|0098|98)/', '0', $ident);
    }
    return $ident;
}

function account($action, $data, $now) {
    $pdo = db();
    tx_begin($pdo);
    try {
        list($result, $cookie) = account_tx($pdo, $action, $data, $now);
        tx_commit($pdo);
        return [$result, $cookie];
    } catch (Throwable $e) {
        tx_rollback($pdo);
        throw $e;
    }
}

/* $data: شیءِ json_decode(..., false) یا null */
function account_tx($pdo, $action, $data, $now) {
    $get = function ($k, $d = null) use ($data) {
        return (is_object($data) && property_exists($data, $k)) ? $data->$k : $d;
    };
    $sid = hash('sha256', (string) ($_COOKIE['ky'] ?? ''));

    $st = $pdo->prepare('SELECT uid FROM sessions WHERE token=? AND expires>?');
    $st->execute([$sid, $now]);
    $uid = $st->fetchColumn();
    $uid = $uid === false ? null : (string) $uid;
    $cookie = null;

    if ($action === 'signup' || $action === 'login') {
        $ident = normalize_identity($get('id', ''));
        $pw = $get('password');
        if (!is_string($pw) || mb_strlen($pw) < 1 || mb_strlen($pw) > 256
            || mb_strlen($ident) > 254
            || !preg_match('/^(?:09[0-9]{9}|[^\s@]+@[^\s@]+\.[^\s@]{2,})$/u', $ident)) {
            throw new AccountError('شناسه یا رمز معتبر نیست.');
        }
        $st = $pdo->prepare('SELECT * FROM users WHERE identity=?');
        $st->execute([$ident]);
        $user = $st->fetch();

        if ($action === 'signup') {
            $name = trim((string) $get('name', ''));
            $nameLen = mb_strlen($name);
            if ($nameLen < 3 || $nameLen > 80 || $get('consent') !== true) {
                throw new AccountError('نام و پذیرش قوانین الزامی است.');
            }
            if (mb_strlen($pw) < 8 || !preg_match('/[A-Za-z]/', $pw) || !preg_match('/[0-9]/', $pw)) {
                throw new AccountError('رمز باید حداقل ۸ نویسه، حرف و رقم انگلیسی داشته باشد.');
            }
            if ($user) {
                throw new AccountError('این حساب قبلاً ثبت شده است.');
            }
            $uid = bin2hex(random_bytes(16));
            $salt = random_bytes(16);
            $digest = password_hash($pw, PASSWORD_DEFAULT);
            $pdo->prepare('INSERT INTO users VALUES(?,?,?,?,?,?)')
                ->execute([$uid, $ident, $name, $salt, $digest, $now]);
            $pdo->prepare("INSERT INTO subscriptions VALUES(?,'free',?,NULL,NULL)")
                ->execute([$uid, $now]);
            /* اولین کاربرِ ثبت‌نام‌شده مدیر است */
            $ky_cnt = (int) $pdo->query('SELECT COUNT(*) FROM users')->fetchColumn();
            if ($ky_cnt === 1) setting_set($pdo, 'first_uid', $uid);
        } else {
            if (!$user || !password_verify($pw, (string) $user['digest'])) {
                throw new AccountError('شناسه یا رمز اشتباه است.');
            }
            $uid = (string) $user['id'];
        }

        $pdo->prepare('DELETE FROM sessions WHERE token=? OR expires<=?')->execute([$sid, $now]);
        $token = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
        $remember = $get('remember') === true;
        $ttl = $remember ? 30 * KY_DAY : KY_DAY;
        $pdo->prepare('INSERT INTO sessions VALUES(?,?,?)')
            ->execute([hash('sha256', $token), $uid, $now + $ttl]);
        $cookie = ['value' => $token, 'maxage' => $remember ? $ttl : null];
    } elseif ($action === 'me' && !$uid) {
        return [new stdClass(), null];
    } else {
        $given = property_exists((object) $data, 'uid') ? $get('uid') : ($action === 'me' ? $uid : null);
        if (!$uid || (string) $given !== (string) $uid) {
            throw new AccountError('نشست تغییر کرده است. صفحه را دوباره باز کن.');
        }

        if ($action === 'logout' || $action === 'delete') {
            if ($action === 'delete') {
                $u = $pdo->prepare('SELECT * FROM users WHERE id=?');
                $u->execute([$uid]);
                $u = $u->fetch();
                if (!$u || !password_verify((string) $get('password', ''), (string) $u['digest'])) {
                    throw new AccountError('رمز اشتباه است.');
                }
                $pdo->prepare('DELETE FROM users WHERE id=?')->execute([$uid]);
                if (setting_get($pdo, 'first_uid', '') === $uid) setting_del($pdo, 'first_uid');
            }
            $pdo->prepare('DELETE FROM sessions WHERE token=?')->execute([$sid]);
            return [new stdClass(), ['value' => '', 'maxage' => 0]];
        }

        if ($action === 'trial') {
            $st = $pdo->prepare("UPDATE subscriptions SET plan='plus',started=?,ends=? WHERE uid=? AND ends IS NULL");
            $st->execute([$now, $now + 7 * KY_DAY, $uid]);
            if ($st->rowCount() === 0) {
                throw new AccountError('قبلاً از دورهٔ آزمایشی استفاده کرده‌ای.');
            }
        } elseif ($action === 'cancel') {
            $pdo->prepare('UPDATE subscriptions SET cancelled=? WHERE uid=? AND ends>? AND cancelled IS NULL')
                ->execute([$now, $uid, $now]);
        } elseif ($action === 'clear') {
            $pdo->prepare('DELETE FROM results WHERE uid=?')->execute([$uid]);
            $pdo->prepare("UPDATE progress SET content='{}',revision=revision+1 WHERE uid=? AND kind!='preferences'")
                ->execute([$uid]);
        } elseif ($action === 'save') {
            $key = $get('key');
            $value = $get('value');
            if (!in_array($key, KY_KEYS, true) || !is_object($value)) {
                throw new AccountError('داده معتبر نیست.');
            }
            $pdo->prepare(insert_ignore() . " INTO progress VALUES(?,?,'{}',0)")->execute([$uid, $key]);
            $st = $pdo->prepare('UPDATE progress SET content=?,revision=revision+1 WHERE uid=? AND kind=? AND revision=?');
            $st->execute([
                json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                $uid,
                $key,
                $get('revision'),
            ]);
            if ($st->rowCount() === 0) {
                throw new AccountError('این بخش در صفحهٔ دیگری تغییر کرده. صفحه را تازه کن.');
            }
            if ($key === 'kheradyar.kargah.v1' && isset($value->exam) && is_object($value->exam)) {
                $exam = $value->exam;
                $pdo->prepare(insert_ignore() . ' INTO results VALUES(?,?,?)')
                    ->execute([$uid, isset($exam->at) ? $exam->at : 0, isset($exam->pct) ? $exam->pct : 0]);
            }
            return [['ok' => true], null];
        } elseif ($action === 'rename') {
            $name = trim((string) $get('name', ''));
            $nameLen = mb_strlen($name);
            if ($nameLen < 3 || $nameLen > 80) {
                throw new AccountError('نام باید بین ۳ تا ۸۰ نویسه باشد.');
            }
            $pdo->prepare('UPDATE users SET name=? WHERE id=?')->execute([$name, $uid]);
        } elseif ($action === 'password') {
            $cur = (string) $get('current', '');
            $nxt = $get('next');
            $u = $pdo->prepare('SELECT * FROM users WHERE id=?');
            $u->execute([$uid]);
            $u = $u->fetch();
            if (!is_array($u) || !password_verify($cur, (string) $u['digest'])) {
                throw new AccountError('رمزِ فعلی اشتباه است.');
            }
            if (!is_string($nxt) || mb_strlen($nxt) < 8 || mb_strlen($nxt) > 256
                || !preg_match('/[A-Za-z]/', $nxt) || !preg_match('/[0-9]/', $nxt)) {
                throw new AccountError('رمز باید حداقل ۸ نویسه، حرف و رقم انگلیسی داشته باشد.');
            }
            $pdo->prepare('UPDATE users SET digest=? WHERE id=?')
                ->execute([password_hash($nxt, PASSWORD_DEFAULT), $uid]);
            $pdo->prepare('DELETE FROM sessions WHERE uid=? AND token<>?')->execute([$uid, $sid]);
        } elseif ($action !== 'me') {
            throw new AccountError('درخواست نامعتبر است.');
        }
    }

    /* اطلاعاتِ کاربر */
    $u = $pdo->prepare('SELECT id AS uid, name, identity, created FROM users WHERE id=?');
    $u->execute([$uid]);
    $info = $u->fetch();
    if (!is_array($info)) $info = [];
    else $info['created'] = (int) $info['created'];

    $s = $pdo->prepare('SELECT * FROM subscriptions WHERE uid=?');
    $s->execute([$uid]);
    $sub = $s->fetch();
    if (is_array($sub)) {
        if ($sub['cancelled']) $status = 'cancelled';
        elseif ($sub['ends'] === null) $status = 'free';
        elseif ((int) $sub['ends'] <= $now) $status = 'expired';
        else $status = 'active';
        $sub['status'] = $status;
        foreach (['started', 'ends', 'cancelled'] as $f) {
            if ($sub[$f] !== null) $sub[$f] = (int) $sub[$f];
        }
        $info['subscription'] = $sub;
    } else {
        $status = 'free';
        $info['subscription'] = ['status' => 'free'];
    }
    $info['admin'] = is_admin_uid($pdo, $uid);

    if ($action === 'me' && $get('full')) {
        $items = [];
        $q = $pdo->prepare('SELECT * FROM progress WHERE uid=?');
        $q->execute([$uid]);
        foreach ($q->fetchAll() as $r) {
            $items[$r['kind']] = [
                'value' => json_decode((string) $r['content'], false),
                'revision' => (int) $r['revision'],
            ];
        }
        $info['items'] = (object) $items;

        $export = (bool) $get('export');
        $limitOne = !($status === 'active' || $export);
        $sql = 'SELECT stamp, pct FROM results WHERE uid=? ORDER BY stamp DESC' . ($limitOne ? ' LIMIT 1' : '');
        $q = $pdo->prepare($sql);
        $q->execute([$uid]);
        $rows = [];
        foreach ($q->fetchAll() as $r) {
            $rows[] = ['stamp' => (int) $r['stamp'], 'pct' => (float) $r['pct']];
        }
        $info['results'] = $rows;
    }

    return [$info, $cookie];
}

function handle_account($action) {
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($origin !== '') {
        $o = parse_url($origin);
        $h = parse_url('http://' . ($_SERVER['HTTP_HOST'] ?? ''));
        $oHost = strtolower((string) ($o['host'] ?? ''));
        $hHost = strtolower((string) ($h['host'] ?? ''));
        $oPort = (int) ($o['port'] ?? (($o['scheme'] ?? '') === 'https' ? 443 : 80));
        $hPort = (int) ($h['port'] ?? (is_https() ? 443 : 80));
        /* پشتِ پروکسی/CDN ممکن است ۸۰/۴۴۳ جابه‌جا دیده شود؛ نامِ میزبان ملاک است */
        $portOk = $oPort === $hPort
            || (in_array($oPort, [80, 443], true) && in_array($hPort, [80, 443], true));
        if ($oHost === '' || $oHost !== $hHost || !$portOk) {
            http_response_code(403);
            header('Content-Type: application/json; charset=utf-8');
            echo json_encode(['error' => 'مبدأِ درخواست مجاز نیست.'], JSON_UNESCAPED_UNICODE);
            exit;
        }
    }

    $len = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
    if ($len <= 0 || $len > 4000000) {
        return out(400, ['error' => 'حجم داده برای ذخیره بیش از حد مجاز است.']);
    }
    $raw = (string) file_get_contents('php://input');
    $data = json_decode($raw, false);
    if ($data === null && json_last_error() !== JSON_ERROR_NONE) {
        return out(400, ['error' => 'درخواست نامعتبر است.']);
    }

    $cookie = null;
    try {
        list($result, $cookie) = account($action, $data, time());
        $code = 200;
    } catch (AccountError $e) {
        $result = ['error' => $e->getMessage()];
        $code = 400;
    } catch (Throwable $e) {
        error_log('kheradyar api: ' . $e->getMessage());
        $isDb = $e instanceof PDOException || strpos($e->getMessage(), 'db:') === 0;
        $result = ['error' => $isDb ? 'اتصال به پایگاه‌داده برقرار نشد. تنظیمات پایگاه‌داده را بررسی کن.' : 'پردازش درخواست ممکن نشد.'];
        $code = 500;
    }

    if (is_array($cookie)) {
        setcookie('ky', (string) $cookie['value'], [
            'expires' => $cookie['maxage'] === null ? 0 : time() + (int) $cookie['maxage'],
            'path' => '/',
            'httponly' => true,
            'samesite' => 'Strict',
            'secure' => is_https(),
        ]);
    }
    return out($code, $result);
}

/* ------------------------------------------------------------- پنلِ مدیریت
   فقط اولین کاربرِ ثبت‌نام‌شده (first_uid) مدیر است. ورود با رمزِ مدیریت
   (پیش‌فرض: Kheradyar@1404؛ با admin_pass_hash/admin_password در تنظیمات یا
   از خودِ پنل قابل تغییر). نشانیِ پنل هر دقیقه (admin_period) به یک رشتهٔ
   تصادفیِ ۴۳ نویسه‌ای (HMAC-SHA256) عوض می‌شود و فقط برای همان دقیقه معتبر است. */
define('KY_ADMIN_DEFAULT_PASSWORD', 'Kheradyar@1404');
define('KY_ADMIN_TTL', 2 * 3600);

class AdminError extends RuntimeException {
    public $extra;
    public function __construct($message, $status = 400, $extra = null) {
        parent::__construct($message, (int) $status);
        $this->extra = is_array($extra) ? $extra : [];
    }
}

function setting_get($pdo, $k, $default = '') {
    try {
        $st = $pdo->prepare('SELECT v FROM settings WHERE k=?');
        $st->execute([$k]);
        $v = $st->fetchColumn();
        return $v === false ? $default : (string) $v;
    } catch (Throwable $e) {
        return $default;
    }
}

function setting_set($pdo, $k, $v) {
    $pdo->prepare('REPLACE INTO settings(k,v) VALUES(?,?)')->execute([$k, (string) $v]);
}

function setting_del($pdo, $k) {
    $pdo->prepare('DELETE FROM settings WHERE k=?')->execute([$k]);
}

function admin_b64e($raw) {
    return rtrim(strtr(base64_encode((string) $raw), '+/', '-_'), '=');
}

function admin_b64d($text) {
    return base64_decode(strtr((string) $text, '-_', '+/'));
}

function admin_hash($pw) {
    $salt = random_bytes(16);
    $dk = hash_pbkdf2('sha256', (string) $pw, $salt, 120000, 32, true);
    return 'pbkdf2_sha256$120000$' . admin_b64e($salt) . '$' . admin_b64e($dk);
}

function admin_hash_verify($pw, $stored) {
    $stored = (string) $stored;
    if (strpos($stored, 'pbkdf2_sha256$') === 0) {
        $p = explode('$', $stored);
        if (count($p) !== 4) return false;
        $iter = (int) $p[1];
        if ($iter < 1000 || $iter > 5000000) return false;
        $salt = admin_b64d($p[2]);
        $want = admin_b64d($p[3]);
        if ($salt === false || $want === false || $want === '') return false;
        $got = hash_pbkdf2('sha256', (string) $pw, $salt, $iter, strlen($want), true);
        return hash_equals($want, $got);
    }
    /* سازگاری با خروجیِ password_hash (bcrypt/argon) در تنظیمات */
    return password_verify((string) $pw, $stored);
}

function admin_stored_hash($pdo) {
    global $KY_CFG;
    $cfg = (string) ($KY_CFG['admin_pass_hash'] ?? (getenv('KY_ADMIN_PASSWORD_HASH') ?: ''));
    if ($cfg !== '') return $cfg;
    $plain = (string) ($KY_CFG['admin_password'] ?? (getenv('KY_ADMIN_PASSWORD') ?: ''));
    if ($plain !== '') return admin_hash($plain);
    $v = setting_get($pdo, 'admin_pass', '');
    if ($v !== '') return $v;
    return admin_hash(KY_ADMIN_DEFAULT_PASSWORD);
}

function admin_using_default($pdo) {
    global $KY_CFG;
    if ((string) ($KY_CFG['admin_pass_hash'] ?? (getenv('KY_ADMIN_PASSWORD_HASH') ?: '')) !== '') return false;
    if ((string) ($KY_CFG['admin_password'] ?? (getenv('KY_ADMIN_PASSWORD') ?: '')) !== '') return false;
    return setting_get($pdo, 'admin_pass', '') === '';
}

function admin_period() {
    global $KY_CFG;
    $p = (int) ($KY_CFG['admin_period'] ?? (getenv('KY_ADMIN_PERIOD') ?: 60));
    return $p >= 1 ? $p : 60;
}

function admin_bucket($now) {
    return intdiv((int) $now, admin_period());
}

function admin_bucket_end($now) {
    return (admin_bucket($now) + 1) * admin_period();
}

function admin_secret($pdo) {
    global $KY_CFG;
    $v = setting_get($pdo, 'admin_secret', '');
    if ($v !== '') return $v;
    $cfg = trim((string) ($KY_CFG['admin_secret'] ?? (getenv('KY_ADMIN_SECRET') ?: '')));
    if ($cfg !== '') return $cfg;
    $v = bin2hex(random_bytes(32));
    setting_set($pdo, 'admin_secret', $v);
    return $v;
}

function admin_url_token($pdo, $now) {
    $mac = hash_hmac('sha256', 'ky-admin-url|' . admin_bucket($now), admin_secret($pdo), true);
    return admin_b64e($mac);
}

function admin_token_valid($pdo, $token, $now) {
    if (!is_string($token) || strlen($token) < 20 || strlen($token) > 200) return false;
    return hash_equals(admin_url_token($pdo, $now), $token);
}

function admin_cookie_make($pdo, $uid, $now) {
    $exp = $now + KY_ADMIN_TTL;
    $sig = admin_b64e(hash_hmac('sha256', 'ky-admin-session|' . $exp . '|' . $uid, admin_secret($pdo), true));
    return [$exp . '.' . $sig, $exp];
}

function admin_cookie_valid($pdo, $now, $uid) {
    $raw = $_COOKIE['ky_admin'] ?? '';
    if (!is_string($raw) || $raw === '') return false;
    $parts = explode('.', $raw, 2);
    if (count($parts) !== 2) return false;
    $exp = (int) $parts[0];
    if ($exp <= $now) return false;
    $sig = admin_b64e(hash_hmac('sha256', 'ky-admin-session|' . $exp . '|' . $uid, admin_secret($pdo), true));
    return hash_equals($sig, $parts[1]);
}

function admin_set_cookie($value, $maxage) {
    setcookie('ky_admin', (string) $value, [
        'expires' => $maxage <= 0 ? time() - 3600 : time() + (int) $maxage,
        'path' => '/',
        'httponly' => true,
        'samesite' => 'Strict',
        'secure' => is_https(),
    ]);
}

function first_uid($pdo) {
    global $DB_DRIVER;
    $v = setting_get($pdo, 'first_uid', '');
    if ($v !== '') {
        $st = $pdo->prepare('SELECT 1 FROM users WHERE id=?');
        $st->execute([$v]);
        if ($st->fetchColumn() !== false) return $v;
    }
    $sql = $DB_DRIVER === 'mysql'
        ? 'SELECT id FROM users ORDER BY created ASC, id ASC LIMIT 1'
        : 'SELECT id FROM users ORDER BY created ASC, rowid ASC LIMIT 1';
    $id = $pdo->query($sql)->fetchColumn();
    if ($id === false) return '';
    setting_set($pdo, 'first_uid', (string) $id);
    return (string) $id;
}

function is_admin_uid($pdo, $uid) {
    if (!is_string($uid) || $uid === '') return false;
    $first = first_uid($pdo);
    return $first !== '' && hash_equals($first, $uid);
}

function session_uid($pdo, $now) {
    $raw = $_COOKIE['ky'] ?? '';
    if (!is_string($raw) || $raw === '') return null;
    $st = $pdo->prepare('SELECT uid FROM sessions WHERE token=? AND expires>?');
    $st->execute([hash('sha256', $raw), $now]);
    $uid = $st->fetchColumn();
    return $uid === false ? null : (string) $uid;
}

function admin_ai_overrides($pdo) {
    $ov = [];
    foreach (['style' => 'ai_style', 'model' => 'ai_model', 'url' => 'ai_url', 'key' => 'ai_key', 'session' => 'ai_session', 'search' => 'search_key', 'proxy' => 'proxy_socks5'] as $k => $sk) {
        $v = setting_get($pdo, $sk, '');
        if ($v === '') continue;
        if ($k === 'style' && !in_array($v, ['chat', 'responses', 'deepseek'], true)) continue;
        $ov[$k] = $v;
    }
    /* ورکرِ Cloudflare: ردیفِ خالی هم معنا دارد (یعنی از پنل غیرفعال شده و
       مقدارِ app/ai-config.js نادیده گرفته می‌شود)؛ نبودِ ردیف = برگشت به فایل. */
    $w = setting_get($pdo, 'worker_url', null);
    if ($w !== null) $ov['worker'] = trim((string) $w);
    $t = setting_get($pdo, 'worker_token', '');
    if ($t !== '') $ov['token'] = $t;
    return $ov;
}

/* برای proxy_llm: تنظیماتِ ذخیره‌شده در پنل (اگر جدول/پایگاه‌داده در دسترس نباشد، خالی) */
function ai_overrides() {
    try {
        return admin_ai_overrides(db());
    } catch (Throwable $e) {
        return [];
    }
}

function ai_mask($s) {
    $s = (string) $s;
    $len = strlen($s);
    if ($len === 0) return '';
    if ($len <= 10) return str_repeat('•', $len);
    return substr($s, 0, 4) . '…' . substr($s, -4);
}

/* ماسکِ فهرستِ پروکسی‌ها (هر خط/کاما یکی) با «،» جدا می‌شود */
function ai_mask_proxies($raw) {
    $parts = [];
    foreach (ky_proxy_split($raw) as $x) {
        $x = trim((string) $x);
        if ($x !== '') $parts[] = ai_mask($x);
    }
    return implode('، ', $parts);
}

function admin_ai_cfg($pdo) {
    global $AI_STYLE, $AI_MODEL, $GROQ_URL, $GROQ_KEY, $DS_SESSION, $SERPER_KEY, $SOCKS5_PROXY;
    $ov = admin_ai_overrides($pdo);
    $wf = ky_worker_file_cfg();
    $cfg = [
        'style' => $ov['style'] ?? $AI_STYLE,
        'model' => $ov['model'] ?? $AI_MODEL,
        'url' => $ov['url'] ?? $GROQ_URL,
        'key' => $ov['key'] ?? $GROQ_KEY,
        'session' => $ov['session'] ?? $DS_SESSION,
        'search' => $ov['search'] ?? $SERPER_KEY,
        'proxy' => $ov['proxy'] ?? $SOCKS5_PROXY,
        'worker' => array_key_exists('worker', $ov) ? $ov['worker'] : $wf['worker'],
        'token' => $ov['token'] ?? $wf['token'],
    ];
    return [$ov, $cfg];
}

/* نشانی/توکنِ ورکرِ Cloudflare در app/ai-config.js (اگر تنظیم شده باشد). وقتی ورکر
   فعال است، درخواست‌های مدل مستقیم از مرورگر به ورکر می‌روند و از سرور و
   پروکسیِ پنل عبور نمی‌کنند. مقادیرِ ذخیره‌شده در پنلِ مدیریت (worker_url /
   worker_token) بر این فایل اولویت دارند. */
function ky_worker_file_cfg() {
    $out = ['worker' => '', 'token' => ''];
    $f = __DIR__ . '/app/ai-config.js';
    if (!is_file($f)) return $out;
    $s = @file_get_contents($f, false, null, 0, 4000);
    if (!is_string($s)) return $out;
    $s = preg_replace('#/\*.*?\*/#s', '', $s);
    $s = preg_replace('#(^|\s)//[^\n]*#', '', $s);
    if (preg_match('/worker\s*:\s*["\']([^"\']+)["\']/', $s, $m)) $out['worker'] = trim($m[1]);
    if (preg_match('/token\s*:\s*["\']([^"\']+)["\']/', $s, $m)) $out['token'] = trim($m[1]);
    return $out;
}

/* نشانیِ مؤثرِ ورکر: اگر پنل worker_url را ذخیره کرده باشد (حتی خالی = غیرفعال)
   همان، وگرنه مقدارِ app/ai-config.js. */
function ky_worker_url() {
    try {
        $w = setting_get(db(), 'worker_url', null);
        if ($w !== null) return trim((string) $w);
    } catch (Throwable $e) {
    }
    $f = ky_worker_file_cfg();
    return $f['worker'];
}

function ai_info($pdo) {
    global $AI_STYLE, $AI_MODEL, $GROQ_URL;
    list($ov, $cfg) = admin_ai_cfg($pdo);
    $wf = ky_worker_file_cfg();
    return [
        'style' => $cfg['style'],
        'model' => $cfg['model'],
        'url' => $cfg['url'],
        'key_set' => $cfg['key'] !== '',
        'key_hint' => ai_mask($cfg['key']),
        'session_set' => $cfg['session'] !== '',
        'session_hint' => ai_mask($cfg['session']),
        'search_set' => $cfg['search'] !== '',
        'search_hint' => ai_mask($cfg['search']),
        'proxy_set' => $cfg['proxy'] !== '',
        'proxy_hint' => ai_mask_proxies($cfg['proxy']),
        'proxy_count' => count(ky_proxy_list($cfg['proxy'])),
        'worker' => $cfg['worker'],
        'worker_source' => array_key_exists('worker', $ov) ? 'panel' : ($wf['worker'] !== '' ? 'file' : ''),
        'token_set' => $cfg['token'] !== '',
        'token_hint' => ai_mask($cfg['token']),
        'token_source' => isset($ov['token']) ? 'panel' : ($wf['token'] !== '' ? 'file' : ''),
        'overrides' => array_keys($ov),
        'base' => ['style' => $AI_STYLE, 'model' => $AI_MODEL, 'url' => $GROQ_URL],
    ];
}

function admin_ai_test($cfg) {
    if (($cfg['style'] ?? 'chat') === 'deepseek') {
        return ['ok' => false, 'error' => 'آزمونِ اتصال برای سبکِ «دیپ‌سیکِ وب» پشتیبانی نمی‌شود؛ از بخشِ گفت‌وگو استفاده کن.'];
    }
    if (($cfg['key'] ?? '') === '') return ['ok' => false, 'error' => 'کلیدِ API تنظیم نشده است.'];
    if (($cfg['url'] ?? '') === '') return ['ok' => false, 'error' => 'نشانیِ سرویس تنظیم نشده است.'];
    if (!function_exists('curl_init')) return ['ok' => false, 'error' => 'افزونهٔ curl روی هاست فعال نیست.'];
    $style = $cfg['style'] ?? 'chat';
    $model = $cfg['model'] ?? '';
    if ($style === 'responses') {
        $body = json_encode([
            'model' => $model,
            'input' => [['role' => 'user', 'content' => [['type' => 'input_text', 'text' => 'سلام']]]],
            'stream' => false,
            'max_output_tokens' => 16,
        ], JSON_UNESCAPED_UNICODE);
        $headers = [
            'Authorization: Bearer ' . $cfg['key'],
            'Content-Type: application/json',
            'Accept: application/json',
            'User-Agent: codex_cli_rs/1.0.0',
            'originator: codex_cli_rs',
        ];
    } else {
        $body = json_encode([
            'model' => $model,
            'messages' => [['role' => 'user', 'content' => 'سلام']],
            'stream' => false,
            'max_tokens' => 8,
        ], JSON_UNESCAPED_UNICODE);
        $headers = [
            'Authorization: Bearer ' . $cfg['key'],
            'Content-Type: application/json',
            'Accept: application/json',
        ];
    }
    $t0 = microtime(true);
    $r = ky_curl_fetch($cfg['url'], [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => $body,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 25,
        CURLOPT_CONNECTTIMEOUT => 10,
    ], [429], $cfg['proxy'] ?? '');
    $resp = $r['body'];
    $status = $r['code'];
    $err = $r['err'];
    $ms = (int) round((microtime(true) - $t0) * 1000);
    if ($resp === false) return ['ok' => false, 'error' => 'ارتباط برقرار نشد: ' . $err, 'ms' => $ms];
    $j = json_decode((string) $resp, true);
    if ($status >= 200 && $status < 300) {
        $reply = '';
        if (is_array($j)) {
            if (isset($j['choices'][0]['message']['content'])) $reply = (string) $j['choices'][0]['message']['content'];
            elseif (isset($j['output_text'])) $reply = (string) $j['output_text'];
            elseif (isset($j['output']) && is_array($j['output'])) {
                foreach ($j['output'] as $item) {
                    if (!is_array($item) || !isset($item['content']) || !is_array($item['content'])) continue;
                    foreach ($item['content'] as $c) {
                        if (is_array($c) && isset($c['text'])) $reply .= (string) $c['text'];
                    }
                }
            }
        }
        $reply = trim(preg_replace('/\s+/u', ' ', $reply));
        return ['ok' => true, 'status' => $status, 'reply' => mb_substr($reply, 0, 160), 'ms' => $ms];
    }
    $msg = '';
    if (is_array($j)) {
        if (isset($j['error']['message'])) $msg = (string) $j['error']['message'];
        elseif (isset($j['error']) && is_string($j['error'])) $msg = $j['error'];
        elseif (isset($j['message'])) $msg = (string) $j['message'];
    }
    if ($msg === '') $msg = substr(trim(strip_tags((string) $resp)), 0, 200);
    return ['ok' => false, 'status' => $status, 'error' => $msg, 'ms' => $ms];
}

/* تنظیماتِ عمومیِ مدل برای صفحه‌ها: مدل، نشانیِ ورکر و توکنِ ورکر (توکن را خودِ
   مرورگر در X-Ky-Token می‌فرستد). کلیدِ API هرگز این‌جا برنمی‌گردد. */
function public_ai_cfg() {
    try {
        list(, $cfg) = admin_ai_cfg(db());
        return $cfg;
    } catch (Throwable $e) {
        $wf = ky_worker_file_cfg();
        global $AI_STYLE, $AI_MODEL;
        return ['style' => $AI_STYLE, 'model' => $AI_MODEL, 'worker' => $wf['worker'], 'token' => $wf['token']];
    }
}

function handle_ai_config() {
    if (!gate_open()) {
        return out(403, ['error' => 'دروازه بسته است؛ اول از پنل وارد شو.']);
    }
    $cfg = public_ai_cfg();
    return out(200, [
        'ok' => true,
        'style' => (string) ($cfg['style'] ?? 'chat'),
        'model' => (string) ($cfg['model'] ?? ''),
        'worker' => (string) ($cfg['worker'] ?? ''),
        'token' => (string) ($cfg['token'] ?? ''),
        'build' => KY_API_BUILD,
    ]);
}

function origin_ok() {
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($origin === '') return true;
    $o = parse_url($origin);
    $h = parse_url('http://' . ($_SERVER['HTTP_HOST'] ?? ''));
    $oHost = strtolower((string) ($o['host'] ?? ''));
    $hHost = strtolower((string) ($h['host'] ?? ''));
    $oPort = (int) ($o['port'] ?? (($o['scheme'] ?? '') === 'https' ? 443 : 80));
    $hPort = (int) ($h['port'] ?? (is_https() ? 443 : 80));
    $portOk = $oPort === $hPort
        || (in_array($oPort, [80, 443], true) && in_array($hPort, [80, 443], true));
    return $oHost !== '' && $oHost === $hHost && $portOk;
}

function handle_admin($path) {
    global $DB_DRIVER;
    if (!origin_ok()) return out(403, ['error' => 'مبدأِ درخواست مجاز نیست.']);
    $len = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
    if ($len <= 0 || $len > 1000000) return out(400, ['error' => 'درخواست نامعتبر است.']);
    $raw = (string) file_get_contents('php://input');
    $data = json_decode($raw, false);
    if (!is_object($data)) return out(400, ['error' => 'درخواست نامعتبر است.']);
    $sub = trim((string) substr((string) $path, strlen('/api/admin')), '/');
    $now = time();
    $get = function ($k, $d = null) use ($data) {
        return property_exists($data, $k) ? $data->$k : $d;
    };
    try {
        $pdo = db();
        $uid = session_uid($pdo, $now);
        $user_row = function () use ($pdo, $uid) {
            $u = $pdo->prepare('SELECT id AS uid, name, identity, created FROM users WHERE id=?');
            $u->execute([$uid]);
            $row = $u->fetch();
            if (!is_array($row)) return new stdClass();
            $row['created'] = (int) $row['created'];
            return $row;
        };
        $token_payload = function () use ($pdo, $now) {
            $token = admin_url_token($pdo, $now);
            $end = admin_bucket_end($now);
            return ['token' => $token, 'url' => 'admin.html?k=' . $token, 'expires' => $end, 'ttl' => $end - $now];
        };

        if ($sub === 'enter') {
            if (!$uid) throw new AdminError('اول وارد حسابِ مدیر شو.', 401);
            if (!is_admin_uid($pdo, $uid)) throw new AdminError('این بخش فقط برای مدیر است.', 403);
            $pw = $get('password');
            if (!is_string($pw) || $pw === '' || strlen($pw) > 256) {
                throw new AdminError('رمزِ مدیریت را وارد کن.', 400);
            }
            $fails = (int) setting_get($pdo, 'admin_fail_n', '0');
            $last = (int) setting_get($pdo, 'admin_fail_at', '0');
            if ($fails >= 5 && $now - $last < 120) {
                throw new AdminError('تلاش‌های ناموفق زیاد بود؛ کمی بعد دوباره امتحان کن.', 429);
            }
            if (!admin_hash_verify($pw, admin_stored_hash($pdo))) {
                if ($now - $last > 300) $fails = 0;
                setting_set($pdo, 'admin_fail_n', (string) ($fails + 1));
                setting_set($pdo, 'admin_fail_at', (string) $now);
                throw new AdminError('رمزِ مدیریت نادرست است.', 401);
            }
            setting_set($pdo, 'admin_fail_n', '0');
            setting_del($pdo, 'admin_fail_at');
            list($cval,) = admin_cookie_make($pdo, $uid, $now);
            admin_set_cookie($cval, KY_ADMIN_TTL);
            return out(200, array_merge(['ok' => true, 'user' => $user_row()], $token_payload()));
        }

        if (!$uid) throw new AdminError('نشستِ حساب معتبر نیست؛ دوباره وارد شو.', 401);
        if (!is_admin_uid($pdo, $uid)) throw new AdminError('این بخش فقط برای مدیر است.', 403);
        if (!admin_cookie_valid($pdo, $now, $uid)) {
            throw new AdminError('نشستِ مدیریت معتبر نیست؛ از داشبورد دوباره وارد شو.', 401);
        }

        if ($sub === 'check') {
            $k = $get('k', '');
            if (!admin_token_valid($pdo, is_string($k) ? $k : '', $now)) {
                throw new AdminError('آدرسِ مدیریت منقضی شد؛ از داشبورد دوباره وارد شو.', 401, ['expired' => true]);
            }
            list($cval,) = admin_cookie_make($pdo, $uid, $now);
            admin_set_cookie($cval, KY_ADMIN_TTL);
            return out(200, array_merge([
                'ok' => true, 'user' => $user_row(), 'default_password' => admin_using_default($pdo),
            ], $token_payload()));
        }

        if ($sub === 'token') {
            return out(200, array_merge(['ok' => true], $token_payload()));
        }

        if ($sub === 'state') {
            $first = first_uid($pdo);
            $order = $DB_DRIVER === 'mysql' ? 'created ASC, id ASC' : 'created ASC, rowid ASC';
            $rows = $pdo->query('SELECT id AS uid, name, identity, created FROM users ORDER BY ' . $order)->fetchAll();
            $stats = ['users' => 0, 'active' => 0, 'cancelled' => 0, 'expired' => 0, 'free' => 0, 'results' => 0, 'items' => 0];
            $sq = $pdo->prepare('SELECT * FROM subscriptions WHERE uid=?');
            $rq = $pdo->prepare('SELECT COUNT(*) FROM results WHERE uid=?');
            $pq = $pdo->prepare('SELECT COUNT(*) FROM progress WHERE uid=?');
            $users = [];
            foreach ($rows as $r) {
                $sq->execute([$r['uid']]);
                $sub = $sq->fetch();
                if (!is_array($sub)) {
                    $sub = ['uid' => $r['uid'], 'plan' => 'free', 'started' => null, 'ends' => null, 'cancelled' => null];
                }
                $status = $sub['cancelled'] ? 'cancelled' : ($sub['ends'] === null ? 'free' : ((int) $sub['ends'] <= $now ? 'expired' : 'active'));
                $sub['status'] = $status;
                foreach (['started', 'ends', 'cancelled'] as $f) {
                    if ($sub[$f] !== null) $sub[$f] = (int) $sub[$f];
                }
                $rq->execute([$r['uid']]);
                $rc = (int) $rq->fetchColumn();
                $pq->execute([$r['uid']]);
                $pc = (int) $pq->fetchColumn();
                $stats['users']++;
                if (isset($stats[$status])) $stats[$status]++;
                $stats['results'] += $rc;
                $stats['items'] += $pc;
                $users[] = [
                    'uid' => (string) $r['uid'], 'name' => (string) $r['name'], 'identity' => (string) $r['identity'],
                    'created' => (int) $r['created'], 'subscription' => $sub,
                    'results' => $rc, 'items' => $pc, 'admin' => ($r['uid'] === $first),
                ];
            }
            return out(200, array_merge([
                'ok' => true, 'now' => $now, 'build' => KY_API_BUILD, 'user' => $user_row(), 'users' => $users, 'stats' => $stats,
                'ai' => ai_info($pdo), 'default_password' => admin_using_default($pdo),
            ], $token_payload()));
        }

        if ($sub === 'subscription') {
            $target = (string) $get('uid', '');
            $act = (string) $get('action', '');
            $st = $pdo->prepare('SELECT * FROM subscriptions WHERE uid=?');
            $st->execute([$target]);
            $sub = $st->fetch();
            if (!is_array($sub)) throw new AdminError('کاربر پیدا نشد.', 400);
            $days_fn = function () use ($get) {
                $d = $get('days', 30);
                if (is_bool($d) || (!is_int($d) && !is_float($d) && !(is_string($d) && ctype_digit($d)))) {
                    throw new AdminError('مدتِ اشتراک معتبر نیست.', 400);
                }
                $d = (int) $d;
                if ($d < 1 || $d > 3650) throw new AdminError('مدتِ اشتراک باید بین ۱ تا ۳۶۵۰ روز باشد.', 400);
                return $d;
            };
            if ($act === 'set_plus') {
                $d = $days_fn();
                $pdo->prepare("UPDATE subscriptions SET plan='plus',started=?,ends=?,cancelled=NULL WHERE uid=?")
                    ->execute([$now, $now + $d * KY_DAY, $target]);
            } elseif ($act === 'extend') {
                $d = $days_fn();
                $base = ($sub['ends'] !== null && (int) $sub['ends'] > $now) ? (int) $sub['ends'] : $now;
                $started = $sub['started'] !== null ? (int) $sub['started'] : $now;
                $pdo->prepare("UPDATE subscriptions SET plan='plus',started=?,ends=?,cancelled=NULL WHERE uid=?")
                    ->execute([$started, $base + $d * KY_DAY, $target]);
            } elseif ($act === 'cancel') {
                if ($sub['ends'] === null || $sub['cancelled'] !== null) {
                    throw new AdminError('اشتراکِ فعالی برای لغو نیست.', 400);
                }
                $pdo->prepare('UPDATE subscriptions SET cancelled=? WHERE uid=?')->execute([$now, $target]);
            } elseif ($act === 'free') {
                $pdo->prepare("UPDATE subscriptions SET plan='free',started=?,ends=NULL,cancelled=NULL WHERE uid=?")
                    ->execute([$now, $target]);
            } else {
                throw new AdminError('عملیاتِ اشتراک معتبر نیست.', 400);
            }
            $st->execute([$target]);
            $fresh = $st->fetch();
            $status = $fresh['cancelled'] ? 'cancelled' : ($fresh['ends'] === null ? 'free' : ((int) $fresh['ends'] <= $now ? 'expired' : 'active'));
            $fresh['status'] = $status;
            foreach (['started', 'ends', 'cancelled'] as $f) {
                if ($fresh[$f] !== null) $fresh[$f] = (int) $fresh[$f];
            }
            return out(200, ['ok' => true, 'uid' => $target, 'subscription' => $fresh]);
        }

        if ($sub === 'user') {
            $target = (string) $get('uid', '');
            $act = (string) $get('action', '');
            $st = $pdo->prepare('SELECT 1 FROM users WHERE id=?');
            $st->execute([$target]);
            if ($st->fetchColumn() === false) throw new AdminError('کاربر پیدا نشد.', 400);
            if ($act === 'rename') {
                $name = trim((string) $get('name', ''));
                $nlen = mb_strlen($name);
                if ($nlen < 3 || $nlen > 80) throw new AdminError('نام باید بین ۳ تا ۸۰ نویسه باشد.', 400);
                $pdo->prepare('UPDATE users SET name=? WHERE id=?')->execute([$name, $target]);
                return out(200, ['ok' => true, 'uid' => $target, 'name' => $name]);
            }
            if ($act === 'delete') {
                if ($target === $uid) throw new AdminError('نمی‌توانی حسابِ خودت را از پنل حذف کنی.', 400);
                $pdo->prepare('DELETE FROM users WHERE id=?')->execute([$target]);
                if (setting_get($pdo, 'first_uid', '') === $target) setting_del($pdo, 'first_uid');
                return out(200, ['ok' => true, 'uid' => $target]);
            }
            throw new AdminError('عملیاتِ کاربر معتبر نیست.', 400);
        }

        if ($sub === 'ai-set') {
            if (property_exists($data, 'style') && $data->style !== null) {
                $s = strtolower(trim((string) $data->style));
                if ($s === '') setting_del($pdo, 'ai_style');
                elseif (in_array($s, ['chat', 'responses', 'deepseek'], true)) setting_set($pdo, 'ai_style', $s);
                else throw new AdminError('سبکِ مدل معتبر نیست.', 400);
            }
            if (property_exists($data, 'model') && $data->model !== null) {
                $m = trim((string) $data->model);
                if (mb_strlen($m) > 120) throw new AdminError('نامِ مدل خیلی بلند است.', 400);
                if ($m === '') setting_del($pdo, 'ai_model');
                else setting_set($pdo, 'ai_model', $m);
            }
            if (property_exists($data, 'url') && $data->url !== null) {
                $u = trim((string) $data->url);
                if ($u === '') setting_del($pdo, 'ai_url');
                elseif (preg_match('#^https?://[^\s]+$#i', $u) && strlen($u) <= 400) setting_set($pdo, 'ai_url', $u);
                else throw new AdminError('نشانیِ سرویس باید با http:// یا https:// شروع شود.', 400);
            }
            if ($get('clear_key', false) === true) setting_del($pdo, 'ai_key');
            $key = $get('key', null);
            if (is_string($key) && trim($key) !== '') {
                $key = trim($key);
                if (strlen($key) > 600) throw new AdminError('کلیدِ API خیلی بلند است.', 400);
                setting_set($pdo, 'ai_key', $key);
            }
            if ($get('clear_session', false) === true) setting_del($pdo, 'ai_session');
            $ses = $get('session', null);
            if (is_string($ses) && trim($ses) !== '') {
                $ses = trim($ses);
                if (strlen($ses) > 2000) throw new AdminError('نشستِ دیپ‌سیک خیلی بلند است.', 400);
                setting_set($pdo, 'ai_session', $ses);
            }
            if ($get('clear_search', false) === true) setting_del($pdo, 'search_key');
            $srk = $get('search', null);
            if (is_string($srk) && trim($srk) !== '') {
                $srk = trim($srk);
                if (strlen($srk) > 200) throw new AdminError('کلیدِ جست‌وجوی گوگل خیلی بلند است.', 400);
                setting_set($pdo, 'search_key', $srk);
            }
            if ($get('clear_proxy', false) === true) setting_del($pdo, 'proxy_socks5');
            $px = $get('proxy', null);
            if (is_string($px) && trim($px) !== '') {
                $px = trim($px);
                if (strlen($px) > 2000) throw new AdminError('فهرستِ پروکسی خیلی بلند است (حداکثر ۲۰۰۰ نویسه).', 400);
                $items = [];
                foreach (ky_proxy_split($px) as $item) {
                    $item = trim((string) $item);
                    if ($item === '') continue;
                    if (ky_proxy_parse($item) === null) {
                        throw new AdminError('نشانیِ پروکسی معتبر نیست؛ هر خط یک پروکسی به شکل host:port یا user:pass@host:port بنویس.', 400);
                    }
                    $items[] = $item;
                }
                if (!$items) {
                    throw new AdminError('نشانیِ پروکسی معتبر نیست؛ هر خط یک پروکسی به شکل host:port یا user:pass@host:port بنویس.', 400);
                }
                if (count($items) > 20) throw new AdminError('حداکثر ۲۰ پروکسی می‌توانی بگذاری.', 400);
                setting_set($pdo, 'proxy_socks5', implode("\n", $items));
            }
            /* ورکرِ Cloudflare: مقدارِ خالی یعنی «از پنل غیرفعال» (فایلِ ai-config.js نادیده)؛
               clear_worker یعنی حذفِ مقدارِ پنل و برگشت به فایل. */
            if (property_exists($data, 'worker') && $data->worker !== null) {
                $w = trim((string) $data->worker);
                if ($w === '') setting_set($pdo, 'worker_url', '');
                elseif (preg_match('#^https?://[^\s]+$#i', $w) && strlen($w) <= 400) setting_set($pdo, 'worker_url', $w);
                else throw new AdminError('نشانیِ ورکر باید با http:// یا https:// شروع شود.', 400);
            }
            if ($get('clear_worker', false) === true) setting_del($pdo, 'worker_url');
            if ($get('clear_token', false) === true) setting_del($pdo, 'worker_token');
            $wt = $get('token', null);
            if (is_string($wt) && trim($wt) !== '') {
                $wt = trim($wt);
                if (strlen($wt) > 300) throw new AdminError('توکنِ ورکر خیلی بلند است.', 400);
                setting_set($pdo, 'worker_token', $wt);
            }
            return out(200, ['ok' => true, 'ai' => ai_info($pdo)]);
        }

        if ($sub === 'ai-test') {
            list(, $cfg) = admin_ai_cfg($pdo);
            /* مقادیرِ تایپ‌شده در فرم (حتی ذخیره‌نشده) برای آزمون به کار می‌روند */
            foreach (['style', 'model', 'url', 'key', 'session'] as $f) {
                $v = $get($f);
                if (is_string($v) && trim($v) !== '') $cfg[$f] = trim($v);
            }
            $px = $get('proxy');
            if (is_string($px) && trim($px) !== '') {
                if (!ky_proxy_list($px)) {
                    return out(200, ['ok' => false, 'error' => 'نشانیِ پروکسی معتبر نیست؛ هر خط یک پروکسی به شکل host:port یا user:pass@host:port بنویس.']);
                }
                $cfg['proxy'] = trim($px);
            }
            return out(200, admin_ai_test($cfg));
        }

        if ($sub === 'proxy-test') {
            $px = $get('proxy');
            if (is_string($px) && trim($px) !== '') {
                if (!ky_proxy_list($px)) {
                    return out(200, ['ok' => false, 'error' => 'نشانیِ پروکسی معتبر نیست؛ هر خط یک پروکسی به شکل host:port یا user:pass@host:port بنویس.']);
                }
                $raw = trim($px);
            } else {
                list(, $cfg) = admin_ai_cfg($pdo);
                $raw = $cfg['proxy'];
            }
            return out(200, admin_proxy_test($raw));
        }

        if ($sub === 'password') {
            $cur = $get('current');
            $next = $get('next');
            if (!is_string($cur) || !is_string($next)) throw new AdminError('درخواست نامعتبر است.', 400);
            if (!admin_hash_verify($cur, admin_stored_hash($pdo))) throw new AdminError('رمزِ فعلی نادرست است.', 401);
            $nlen = mb_strlen($next);
            if ($nlen < 8 || $nlen > 128 || !preg_match('/[A-Za-z]/', $next) || !preg_match('/[0-9]/', $next)) {
                throw new AdminError('رمزِ جدید باید حداقل ۸ نویسه، حرف و رقم انگلیسی داشته باشد.', 400);
            }
            setting_set($pdo, 'admin_pass', admin_hash($next));
            /* چرخشِ کلیدِ امضا: نشانی‌ها و نشست‌های مدیریتیِ قبلی باطل می‌شوند */
            setting_set($pdo, 'admin_secret', bin2hex(random_bytes(32)));
            list($cval,) = admin_cookie_make($pdo, $uid, $now);
            admin_set_cookie($cval, KY_ADMIN_TTL);
            return out(200, array_merge(['ok' => true], $token_payload()));
        }

        throw new AdminError('درخواست نامعتبر است.', 400);
    } catch (AdminError $e) {
        $payload = ['error' => $e->getMessage()];
        if (!empty($e->extra)) $payload = array_merge($payload, $e->extra);
        return out($e->getCode() ?: 400, $payload);
    } catch (Throwable $e) {
        error_log('kheradyar admin: ' . $e->getMessage());
        return out(500, ['error' => 'پردازش درخواست ممکن نشد.']);
    }
}

/* ------------------------------------------------------------- سلامت‌سنجی
   GET /api/ping → وضعیتِ سرور و پایگاه‌داده بدونِ هیچ رمزی.
   اگر این نشانی JSON برنگرداند، یعنی درخواست‌ها اصلاً به api.php نمی‌رسند
   (مشکلِ .htaccess یا جای فایل‌ها) یا PHP خطای مرگبار داده است. */
function handle_ping() {
    global $KY_CFG_FILE, $DB_DRIVER, $DB_HOST, $DB_NAME, $DB_USER, $DB_PORT, $GATE_TTL;
    $info = [
        'ok' => true,
        'service' => 'kheradyar-api',
        'build' => KY_API_BUILD,
        'php' => PHP_VERSION,
        'config' => is_file((string) $KY_CFG_FILE),
        'https' => is_https(),
        'pdo' => class_exists('PDO') ? PDO::getAvailableDrivers() : [],
        'db_driver' => $DB_DRIVER,
        'db_host' => $DB_HOST,
        'db_port' => $DB_PORT,
        'db_name' => $DB_NAME,
        'db_user' => $DB_USER,
        'gate_ttl' => $GATE_TTL,
        'db' => false,
        'db_error' => null,
    ];
    try {
        $pdo = db();
        $pdo->query('SELECT 1');
        $info['db'] = true;
    } catch (Throwable $e) {
        $info['db_error'] = substr(preg_replace('/\s+/', ' ', $e->getMessage()), 0, 240);
    }
    return out(200, $info);
}

/* ------------------------------------------------------------- مسیریابی */
set_exception_handler(function ($e) {
    error_log('kheradyar api: ' . $e->getMessage());
    out(500, ['error' => 'پردازش درخواست ممکن نشد.']);
});

$path = request_path();
if (strpos($path, '/api/') !== 0) {
    return out(404, ['error' => 'not found']);
}
$action = substr($path, 5);
if (($pos = strpos($action, '/')) !== false) {
    $action = substr($action, 0, $pos);
}
if ($action === 'ping') {
    return handle_ping();
}
if (($method = ($_SERVER['REQUEST_METHOD'] ?? 'GET')) !== 'POST') {
    http_response_code(405);
    header('Allow: POST');
    return out(405, ['error' => 'method not allowed']);
}
$ctype = content_type();

if ($action === 'gate' || $action === 'unlock' || $action === 'lock') {
    if ($ctype !== 'application/json') return out(400, ['error' => 'درخواست نامعتبر است.']);
    return handle_gate($action);
}
if ($action === 'llm') {
    if ($ctype !== 'application/json') return out(400, ['error' => ['message' => 'درخواست نامعتبر است.']]);
    return proxy_llm();
}
if ($action === 'ai-config') {
    if ($ctype !== 'application/json') return out(400, ['error' => 'درخواست نامعتبر است.']);
    return handle_ai_config();
}
if ($action === 'poetry') {
    if ($ctype !== 'application/json') return out(400, ['error' => 'درخواست نامعتبر است.']);
    return handle_poetry();
}
if ($action === 'search') {
    if ($ctype !== 'application/json') return out(400, ['error' => 'درخواست نامعتبر است.']);
    return handle_search();
}
if ($action === 'page') {
    if ($ctype !== 'application/json') return out(400, ['error' => 'درخواست نامعتبر است.']);
    return handle_page();
}
if ($action === 'admin') {
    if ($ctype !== 'application/json') return out(400, ['error' => 'درخواست نامعتبر است.']);
    return handle_admin($path);
}
if ($ctype !== 'application/json') {
    return out(400, ['error' => 'درخواست نامعتبر است.']);
}
return handle_account($action);
