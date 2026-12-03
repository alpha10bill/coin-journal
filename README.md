# 매매일지

USDT 선물 매매를 기록하고 복기하는 개인용 웹앱입니다. 서버 없이 깃허브 Pages에서 돌아가고, 일지 데이터는 **내 비공개 저장소**에 저장됩니다.

## 저장 구조

| 위치 | 내용 | 공개 여부 |
| --- | --- | --- |
| `coin-journal` 저장소 | 앱 코드 (이 폴더) | 공개 |
| `coin-journal-data` 저장소 | 매매 기록, 일지 메모, 캡처 이미지 | **비공개** |
| 브라우저 IndexedDB | 빠른 표시와 오프라인 작성용 사본 | 내 기기 |

SQLite나 DB 서버는 쓰지 않습니다.

## 처음 한 번: 배포

1. [github.com/new](https://github.com/new)에서 `coin-journal` 저장소를 만듭니다 (Public, README 추가 안 함).
2. 이 폴더에서 아래를 실행합니다. `<아이디>`는 깃허브 아이디로 바꿉니다.

   ```bash
   git init -b main
   git add .
   git commit -m "매매일지"
   git remote add origin git@github.com:<아이디>/coin-journal.git
   git push -u origin main
   ```

3. 저장소의 **Settings → Pages → Build and deployment → Source**를 **GitHub Actions**로 바꿉니다.
4. **Actions** 탭에서 `Deploy to GitHub Pages`가 끝나기를 기다립니다. 3번을 하기 전에 실패했다면 **Re-run all jobs**를 누릅니다.
5. `https://<아이디>.github.io/coin-journal/`에 접속합니다.

## 처음 한 번: 데이터 연동

1. [github.com/new](https://github.com/new)에서 `coin-journal-data` 저장소를 **Private**으로 만듭니다.
2. [Fine-grained 토큰](https://github.com/settings/personal-access-tokens/new)을 만듭니다.
   - Repository access: **Only select repositories** → `coin-journal-data`만
   - Permissions: **Contents → Read and write** (다른 권한은 주지 않습니다)
   - Expiration: 만료일을 정해 둡니다. 만료되면 앱에 "토큰이 만료됐다"는 안내가 뜹니다.
3. 앱의 **설정**에서 아이디, 저장소 이름, 토큰을 넣고 연결합니다.
4. 다른 Mac에서도 같은 주소로 접속해 3번만 한 번 하면 됩니다. 토큰은 기기마다 따로 만드는 것을 권장합니다.

### 동기화는 언제 되나요

저장하고 몇 초 뒤, 창으로 돌아왔을 때, 인터넷이 다시 연결됐을 때, 그리고 화면을 켜 두면 5분마다 자동으로 합니다. 왼쪽 아래 표시가 `동기화됨`이면 올라간 것입니다. **노트북을 덮기 전에 이 표시를 확인하세요.**

두 기기에서 같은 기록의 **서로 다른 칸**을 고치면 둘 다 남습니다. **같은 칸**을 서로 다르게 고치면 더 나중에 고친 쪽이 남고, 밀려난 내용은 **설정 → 보관된 이전 버전**에 보관됩니다. 보관본은 겹침을 발견한 기기에만 있습니다.

## 사용법

- **새 매매:** `N` 키 · 저장은 `⌘↵` 또는 `⌘S`
- **차트 첨부:** `⌘⌃⇧4`로 영역 캡처 → 화면에서 `⌘V`. 끌어다 놓기, 파일 선택, 창 캡처 버튼도 됩니다.
- **복기:** 매매 상세의 `복기`, `다음에는` 칸은 입력하면 자동 저장됩니다. `←` `→`로 앞뒤 매매를 넘깁니다.
- **일지:** 달력에서 날짜를 눌러 그날의 메모를 씁니다.
- **프린트:** 리포트 메뉴에서 일간·기간·매매 1건을 고르고 `인쇄하기`. 인쇄 창에서 `PDF로 저장`을 고르면 파일이 됩니다.
- **분할 청산:** 평균가를 적거나, 거래소의 실현손익을 `실현손익 직접 입력`에 적습니다.

## 알아 둘 것

- **공개되는 것:** 앱 코드와 앱 주소는 누구나 볼 수 있습니다. 일지 데이터는 토큰 없이는 볼 수 없습니다.
- **토큰 보관:** 토큰은 브라우저에 저장됩니다. `<아이디>.github.io` 아래의 다른 Pages 사이트도 같은 저장 공간을 쓰므로, 남이 만든 코드를 같은 계정의 Pages에 올리지 마세요.
- **백업:** 설정에서 가끔 백업 파일을 내려받으세요. 백업 파일에는 매매 기록이 담겨 있으니 공개 저장소에 올리지 않습니다.
- **날짜 기준:** 일별 손익은 Mac의 현지 시각(한국 시간) 자정 기준입니다. 거래소의 일일 손익은 보통 UTC 기준(한국 오전 9시)이라 하루 합계가 다를 수 있습니다.
- **서체:** 영문·숫자는 Mac의 San Francisco, 한글은 Pretendard입니다.

## 개발

```bash
npm install
npm run dev      # 개발 서버
npm test         # 계산·동기화 테스트
npm run build    # 배포용 빌드
```
