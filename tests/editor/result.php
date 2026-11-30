<?php
/* 検査ページ (runner.js) が送る結果を、一時フォルダーの result.json に書くだけ (tests/editor.sh が読む) */
file_put_contents(dirname(__DIR__) . '/result.json', file_get_contents('php://input'));
header('Content-Type: text/plain');
echo "ok\n";
