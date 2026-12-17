<?php
/* ==========================================================================
   خردیار — سلامت‌سنجِ مینیمال (GET /api/ping)
   عمداً با کمترین امکاناتِ زبان نوشته شده تا حتی روی PHP 5.x هم اجرا شود و
   بگوید چرا api.php خطای ۵۰۰ می‌دهد: نسخهٔ PHP، افزونه‌ها، فایلِ تنظیمات،
   اتصالِ پایگاه‌داده و چند خطِ آخرِ error_log.
   هیچ رمز یا کلیدی برنمی‌گرداند.
   ========================================================================== */

error_reporting(0);
@ini_set('display_errors', '0');
@header('Content-Type: application/json; charset=utf-8');
@header('Cache-Control: no-store');

$ky_docroot = dirname(__FILE__);
$ky_cfgfile = dirname($ky_docroot) . '/kheradyar-config.php';

$r = array(
    'ok' => true,
    'service' => 'kheradyar-ping',
    'php' => PHP_VERSION,
    'sapi' => PHP_SAPI,
    'server' => isset($_SERVER['SERVER_SOFTWARE']) ? (string) $_SERVER['SERVER_SOFTWARE'] : '',
    'https' => (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off'),
    'api_php_ok' => version_compare(PHP_VERSION, '7.3.0', '>='),
    'files' => array(
        'api.php' => is_file($ky_docroot . '/api.php'),
        'ping.php' => is_file($ky_docroot . '/ping.php'),
        'htaccess' => is_file($ky_docroot . '/.htaccess'),
        'index.html' => is_file($ky_docroot . '/index.html'),
    ),
    'config_file' => is_file($ky_cfgfile),
    'config_error' => null,
    'ext' => array(
        'pdo' => class_exists('PDO'),
        'pdo_mysql' => extension_loaded('pdo_mysql'),
        'pdo_sqlite' => extension_loaded('pdo_sqlite'),
        'curl' => extension_loaded('curl'),
        'mbstring' => extension_loaded('mbstring'),
        'openssl' => extension_loaded('openssl'),
        'json' => function_exists('json_encode'),
    ),
    'db_config' => null,
    'ai_style' => null,
    'ai_url' => null,
    'ai_model' => null,
    'ai_key_set' => null,
    'ai_hint' => null,
    'db' => null,
    'db_error' => null,
    'log_file' => null,
    'log_tail' => null,
);

/* --- تنظیمات (اگر فایلش یک پوشه بالاتر از ریشهٔ سایت باشد) --- */
$ky_cfg = null;
if (is_file($ky_cfgfile)) {
    try {
        $ky_cfg = include $ky_cfgfile;
    } catch (Exception $e) {
        $r['config_error'] = 'include: ' . $e->getMessage();
    } catch (Error $e) {
        $r['config_error'] = 'include: خط ' . $e->getLine() . ': ' . $e->getMessage();
    }
    if ($ky_cfg !== null && !is_array($ky_cfg)) {
        $r['config_error'] = 'config did not return an array';
    }
}

$ky_db = (is_array($ky_cfg) && isset($ky_cfg['db']) && is_array($ky_cfg['db'])) ? $ky_cfg['db'] : array();
$ky_driver = isset($ky_db['driver']) ? strtolower(trim((string) $ky_db['driver'])) : (!empty($ky_db['name']) ? 'mysql' : 'sqlite');
$ky_host = isset($ky_db['host']) ? (string) $ky_db['host'] : 'localhost';
$ky_port = isset($ky_db['port']) ? (int) $ky_db['port'] : 3306;
$ky_name = isset($ky_db['name']) ? trim((string) $ky_db['name']) : '';
$ky_user = isset($ky_db['user']) ? trim((string) $ky_db['user']) : '';
$ky_pass = isset($ky_db['pass']) ? (string) $ky_db['pass'] : '';
$r['db_config'] = array(
    'driver' => $ky_driver,
    'host' => $ky_host,
    'port' => $ky_port,
    'name' => $ky_name,
    'user' => $ky_user,
);

/* --- سرویسِ مدل: کدام سبک، کجا می‌رود و توکن/کلید از کجا می‌آید (خودِ مقدار هرگز چاپ نمی‌شود) --- */
$ky_ds_session = 'PBg+HYvG6SK8iosIg01A7RXPtyFEq6n3v14nVvmp84CWT1KXW2asIIKZ4Hi9fhGe';
$ky_ds_base = 'https://chat.deepseek.com';
$ky_ai_style = '';
$ky_ai_url = '';
$ky_ai_key = '';
$ky_ai_model = '';
if (is_array($ky_cfg)) {
    if (!empty($ky_cfg['ai_style'])) {
        $ky_ai_style = strtolower(trim((string) $ky_cfg['ai_style']));
    }
    if (!empty($ky_cfg['deepseek_session'])) {
        $ky_ds_session = trim((string) $ky_cfg['deepseek_session']);
    }
    if (!empty($ky_cfg['deepseek_base'])) {
        $ky_ds_base = (string) $ky_cfg['deepseek_base'];
    }
    if (!empty($ky_cfg['ai_url'])) {
        $ky_ai_url = (string) $ky_cfg['ai_url'];
    } elseif (!empty($ky_cfg['groq_url'])) {
        $ky_ai_url = (string) $ky_cfg['groq_url'];
    }
    if (!empty($ky_cfg['ai_key'])) {
        $ky_ai_key = (string) $ky_cfg['ai_key'];
    } elseif (!empty($ky_cfg['groq_key'])) {
        $ky_ai_key = (string) $ky_cfg['groq_key'];
    }
    if (!empty($ky_cfg['ai_model'])) {
        $ky_ai_model = (string) $ky_cfg['ai_model'];
    }
}
if ($ky_ai_style === '') {
    if ($ky_ai_url !== '' && stripos($ky_ai_url, '/responses') !== false) {
        $ky_ai_style = 'responses';
    } else {
        $ky_ai_style = 'chat';
    }
}
if ($ky_ai_style !== 'deepseek' && $ky_ai_style !== 'responses' && $ky_ai_style !== 'chat') {
    $ky_ai_style = 'chat';
}
if ($ky_ai_style === 'deepseek') {
    $ky_ai_url = rtrim($ky_ds_base, '/');
    $ky_ai_key = $ky_ds_session;
    $r['ai_hint'] = 'web session at chat.deepseek.com (unofficial)';
} else {
    if ($ky_ai_url === '') {
        $ky_ai_url = 'https://api.groq.com/openai/v1/chat/completions';
    }
    if ($ky_ai_key === '') {
        $ky_ai_key = '27415fcab35c839da79da1d5080769e2f1d4cb20ce66c22537353d47ce5f18d3';
    }
    if ($ky_ai_model === '') {
        $ky_ai_model = 'openai/gpt-oss-120b';
    }
}
$r['ai_style'] = $ky_ai_style;
$r['ai_url'] = $ky_ai_url;
$r['ai_model'] = ($ky_ai_style === 'deepseek') ? 'deepseek-chat / deepseek-reasoner' : $ky_ai_model;
$r['ai_key_set'] = trim($ky_ai_key) !== '';

/* --- آزمودنِ اتصالِ پایگاه‌داده (فقط اگر api.php هم می‌تواند اجرا شود) --- */
if ($r['api_php_ok'] && $r['config_error'] === null) {
    if ($ky_driver === 'mysql') {
        if (!extension_loaded('pdo_mysql') || !class_exists('PDO')) {
            $r['db'] = false;
            $r['db_error'] = 'pdo_mysql در دسترس نیست';
        } elseif ($ky_name === '' || $ky_user === '') {
            $r['db'] = false;
            $r['db_error'] = 'نام یا کاربر پایگاه‌داده در kheradyar-config.php نیست';
        } else {
            $ky_acct = '';
            $ky_doc = str_replace('\\', '/', (string) (isset($_SERVER['DOCUMENT_ROOT']) ? $_SERVER['DOCUMENT_ROOT'] : ''));
            if (preg_match('#^/home/([^/]+)/#', rtrim($ky_doc, '/') . '/', $ky_m)) {
                $ky_acct = $ky_m[1];
            }
            $ky_names = array($ky_name);
            $ky_users = array($ky_user);
            if ($ky_acct !== '') {
                if (!in_array($ky_acct . '_' . $ky_name, $ky_names, true)) {
                    $ky_names[] = $ky_acct . '_' . $ky_name;
                }
                if (!in_array($ky_acct . '_' . $ky_user, $ky_users, true)) {
                    $ky_users[] = $ky_acct . '_' . $ky_user;
                }
            }
            $ky_last = '';
            foreach ($ky_names as $ky_n) {
                foreach ($ky_users as $ky_u) {
                    try {
                        $ky_dsn = 'mysql:host=' . $ky_host . ($ky_port ? ';port=' . $ky_port : '') . ';dbname=' . $ky_n . ';charset=utf8mb4';
                        $ky_pdo = new PDO($ky_dsn, $ky_u, $ky_pass, array(PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_TIMEOUT => 5));
                        $ky_pdo->query('SELECT 1');
                        $r['db'] = true;
                        $r['db_connected'] = $ky_n . ' / ' . $ky_u;
                        break 2;
                    } catch (Exception $e) {
                        $ky_last = $e->getMessage();
                    }
                }
            }
            if ($r['db'] !== true) {
                $r['db'] = false;
                $r['db_error'] = substr(preg_replace('/\s+/', ' ', $ky_last), 0, 240);
            }
        }
    } else {
        $ky_path = (isset($ky_cfg['db_path']) && $ky_cfg['db_path'] !== '') ? (string) $ky_cfg['db_path'] : dirname($ky_docroot) . '/kheradyar-data/kheradyar.sqlite3';
        $ky_dir = dirname($ky_path);
        $r['db_config']['sqlite_dir_writable'] = is_dir($ky_dir) && is_writable($ky_dir);
        if (!extension_loaded('pdo_sqlite')) {
            $r['db'] = false;
            $r['db_error'] = 'pdo_sqlite در دسترس نیست';
        } else {
            try {
                if (!is_dir($ky_dir)) {
                    @mkdir($ky_dir, 0700, true);
                }
                if (is_dir($ky_dir) && is_writable($ky_dir)) {
                    $ky_pdo = new PDO('sqlite:' . $ky_path);
                    $ky_pdo->query('SELECT 1');
                    $r['db'] = true;
                } else {
                    $r['db'] = true;
                    $r['db_note'] = 'پوشهٔ kheradyar-data قابلِ نوشتن نیست؛ api.php از پوشهٔ موقتِ سرور استفاده می‌کند';
                }
            } catch (Exception $e) {
                $r['db'] = false;
                $r['db_error'] = substr(preg_replace('/\s+/', ' ', $e->getMessage()), 0, 240);
            }
        }
    }
}

/* --- چند خطِ آخرِ error_log برای دیدنِ خطای واقعیِ ۵۰۰ --- */
$ky_logs = array(
    $ky_docroot . '/error_log',
    $ky_docroot . '/php_errorlog',
    dirname($ky_docroot) . '/error_log',
    dirname($ky_docroot) . '/php_errorlog',
    dirname($ky_docroot) . '/logs/error_log',
);
foreach ($ky_logs as $ky_lf) {
    if (is_file($ky_lf) && is_readable($ky_lf)) {
        $ky_size = filesize($ky_lf);
        $ky_fh = @fopen($ky_lf, 'rb');
        if ($ky_fh) {
            if ($ky_size > 1800) {
                fseek($ky_fh, -1800, SEEK_END);
            }
            $ky_tail = fread($ky_fh, 1800);
            fclose($ky_fh);
            if ($ky_tail !== false && $ky_tail !== '') {
                $r['log_file'] = str_replace($ky_docroot, '{docroot}', $ky_lf);
                $r['log_tail'] = $ky_tail;
                break;
            }
        }
    }
}

if (function_exists('json_encode')) {
    echo json_encode($r);
} else {
    echo '{"ok":true,"service":"kheradyar-ping","php":"' . PHP_VERSION . '"}';
}
