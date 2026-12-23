#!/usr/bin/env python3
"""
インストーラの画面を最後までたどる。tests/install.sh から呼ぶ。

  python3 drive.py <サイトの URL> <管理者名> <パスワード>

画面ごとに、ブラウザがすることをまねる:
  言語 -> ja / resource の確認 -> ?resource_check=true (JavaScript が移る先) /
  storage の確認 -> check.txt を実際に取りに行き、見えなければ「いいえ」/
  管理者名 / パスワード -> password.js と同じく md5(user:realm:password) を digest で送る /
  メールアドレス -> 空 / ログインしていない人の権限 -> read

通った画面の名前を 1 行ずつ出し、最後に done と出す。途中で止まったら終了コード 1。
"""
import hashlib
import html
import http.cookiejar
import re
import sys
import urllib.parse
import urllib.request

base, admin, password = sys.argv[1:4]
if not base.endswith('/'):
    base += '/'
origin = '%s://%s' % (urllib.parse.urlsplit(base).scheme, urllib.parse.urlsplit(base).netloc)

jar = http.cookiejar.CookieJar()
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))


def fetch(url, data=None):
    headers = {'Origin': origin} if data is not None else {}
    body = urllib.parse.urlencode(data).encode() if data is not None else None
    request = urllib.request.Request(url, data=body, headers=headers)
    try:
        with opener.open(request) as response:
            return response.status, response.read().decode('utf-8', 'replace')
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode('utf-8', 'replace')


def form_of(page, marker):
    for form in re.findall(r'<form\b[^>]*>.*?</form>', page, re.S):
        if marker in form:
            action = html.unescape(re.search(r'action="([^"]*)"', form).group(1))
            hiddens = dict((html.unescape(n), html.unescape(v)) for n, v in
                           re.findall(r'<input type="hidden" name="([^"]*)" value="([^"]*)"', form))
            return urllib.parse.urljoin(base, action), hiddens
    return None, None


status, page = fetch(base)
for step in range(30):
    if '初期設定が完了しました' in page or 'Initial setup done' in page:
        print('done')
        sys.exit(0)
    if 'name="lang"' in page:
        action, data = form_of(page, 'name="lang"')
        data['lang'] = 'ja'
        print('language')
    elif 'resource_check=true' in page:
        print('resource')
        status, page = fetch(base + '?resource_check=true')
        continue
    elif 'name="storage_check_see"' in page:
        tag = re.search(r'<a\b[^>]*class="storage_check"[^>]*>', page).group(0)
        href = html.unescape(re.search(r'href="([^"]*)"', tag).group(1))
        code, _ = fetch(urllib.parse.urljoin(base, href))
        print('storage')
        if code == 200:
            print('storage が外から見えます', file=sys.stderr)
            sys.exit(1)
        action, data = form_of(page, 'name="storage_check_see"')
        data['storage_check_see'] = 'no'
    elif 'id="password_form"' in page:
        realm = re.search(r"var AUTH_DIGEST_REALM='([^']*)'", page).group(1)
        action, data = form_of(page, 'id="password_form"')
        data['digest'] = hashlib.md5(('%s:%s:%s' % (data['user'], realm, password)).encode()).hexdigest()
        print('password')
    elif 'name="email"' in page:
        action, data = form_of(page, 'name="email"')
        data['email'] = ''
        print('email')
    elif 'name="guest_permission"' in page:
        action, data = form_of(page, 'name="guest_permission"')
        data['guest_permission'] = 'read'
        print('guest')
    elif re.search(r'<input type="text" name="user"', page):
        action, data = form_of(page, 'name="user"')
        data['user'] = admin
        print('admin-user')
    else:
        print('知らない画面です (HTTP %d):' % status, file=sys.stderr)
        print(re.sub(r'<[^>]+>', ' ', page)[:2000], file=sys.stderr)
        sys.exit(1)
    status, page = fetch(action, data)
print('終わりませんでした', file=sys.stderr)
sys.exit(1)
