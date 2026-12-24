# 呼び出し画面(Actions ページ)

**状態: 実装済み(2026-12-24)。結果は末尾「実装結果」** issue #8。issue 6(状態の dict 化と、体制・入眠)で導入した、ホットキーを持たない action を、サイドパネルから呼び出す。あわせて、コマンドの受理の判定(`check_command`)を、「受理したら、意味のある結果になるコマンドだけを受理する」判定に改める。

## 目的
ホットキーを割り当てない action を、**サイドパネルの Actions ページ**から、番号で呼び出せるようにする。issue 6 で `sleep`・`cancel_sleep` に割り当てた**仮のホットキーは、このときに外す**。取れる・取れないの表示が、実際のコマンドの受理と一致するように、`check_command` を見直す。

## 確定事項
1. **Actions ページを開くキーは `_`**(アンダースコア)
2. **action の実行は、数字キー `1`〜`9`**。各番号に対応する action を、ページに表示する
3. **番号と action の対応は、当面、固定**(順次追加する)。**将来、`1`〜`9` に割り当てる action を、利用者がカスタマイズできる**ようにする(今回は、カスタマイズの仕組みは作らない。割り当ての表を、後で、設定から読めるようにできる形にしておく)
4. 仮のホットキー(issue 6 の `l` = `sleep`、`L` = `cancel_sleep`)は、Actions ページに移し、外す
5. **`check_command` は、受理したら意味のある結果になるコマンドだけを受理する**(何も起こらないコマンドは、理由を付けて拒否する)。副作用がないことは変えない
6. **Actions の API の `available`・`reason` は、`check_command` の結果そのもの**(表示用の、別の判定は作らない)
7. **番号の割り当ては `ACTION_SLOTS` だけで持つ**。キーの表(`keymap.py`)には、`_`(種類 `panel`)の行を足し、`l`・`L` の行を消す(種類 `action` の行は作らない)
8. **表示名は、API が返す `label`** を使う(CLI と、今後の GUI クライアントで共通にする)

## check_command に足す判定
| コマンド | 場面 | 今 | 変更後 |
|---|---|---|---|
| `sleep` | すでに入眠体制 | 受理して、何も起こらない | `already` で拒否 |
| `cancel_sleep`(一般に `cancel_*`) | その体制でない | 受理して、何も起こらない | `not_in_stance` で拒否 |
| `rest` | すでに休憩中 | 受理して、何も起こらない | `already` で拒否 |
| `eat` | 足元に獲物がない | 実行の段階で `no_prey` | `check_command` で `no_prey`(前倒し) |
| `drink` | 隣に水がない | 実行の段階で `no_water` | `check_command` で `no_water`(前倒し) |

- **失敗の記憶は、今と同じに残す**: `eat`・`drink` の失敗は、記憶(`remember(..., "no_prey")`・`"no_water"`)に残している。前倒しした後も、コマンドの処理(`Region._apply_command`)で、これらの理由で拒否したときに、同じ記憶を残す。記憶の件数・内容は変えない
- 実行側の `no_prey`・`no_water` の分岐は、二重の判定にならないよう整理する(`eat_here`・`drink` は、NPC の自動の捕食・飲水も使うので、関数の挙動は変えない)
- 判定の順序は、今の順序(止めている状態 → 種類 → スタミナ → 方向 → 睡眠の可否・安全)の後に、上の判定を置く(眠っている間の `cancel_sleep` は、これまでどおり `asleep`)
- **`move` の壁・水の判定は範囲外**: 移動は、受理の後、次に動ける tick に実行されるので、受理と実行の時がずれる(ボクセル化の落下・押しのけで、さらにずれる)。TODO に足す

## 設計(案)
- **割り当ての表**: `ACTION_SLOTS`(番号 1〜9 → action 名)。当面の固定の内容: `1` = `sleep`、`2` = `cancel_sleep`(以降、action が増えるたびに、順に足す)。空の番号は、表示しない(数字キーを押しても、何も起こらない)
- **Actions ページ**(サイドパネルの 3 つ目のページ。`_` で開く・閉じる): `Help`・`Config` と同じ仕組み(`panel.py`・`pages.py`)。見出し行に `[Actions]` が加わる。本文は、番号つきの一覧(`1) Sleep`・`2) Cancel sleep` …。表示名は API の `label`)。取れない action は、薄く(色なし端末では `(unavailable: 理由)`)出す
- **数字キーだけを、ページが使い、他のキー(移動など)は、ゲームに通す**(Help と同じ。パネルの仕組みに、「そのページが使うキー」(`intercepts`)を足す)。**実行後は、ページを開いたまま**、結果(受理・拒否の理由)を、パネルの中に出し、一覧の `available` を取り直す
- **API**: `GET /players/{id}/actions`(本人のみ): `{"tick", "state", "actions": [{"name", "args", "label", "available", "reason"}]}`(`args` は、送るときの引数と同じ形。`move` の方向を区別する。実装時に追加)。`available` は `check_command` が `None` を返すとき真、`reason` は `check_command` が返す拒否の理由(取れるときは `null`)。対象は、プレイヤーのコマンドの種類のうち `respawn` を除くもの(`move` は、方向ごとに 4 つ)。死亡中は 409
- 取得のタイミング: ページを開いたとき、実行後、開いている間は 3 秒ごと
- Help の「Keys」と最下行に、`_`(Actions)が出る(キーの表から生成)
- **拒否の表示**: `view.rejected_text` の「press L to cancel」(解除のホットキーの案内)は、Actions ページでの案内(例: `_ then 2 to cancel`。`ACTION_SLOTS` から作る)に変える。新しい理由(`already`・`not_in_stance`)の表示文を足す

## 仕様の変更
- issue 6 で決めた「体制でないときの `cancel_sleep` は、何も起こらない(拒否もない)」を、**`not_in_stance` で拒否する**に変える(テスト `server/tests/test_state.py` の `test_cancel_sleep_leaves_the_stance_and_does_nothing_otherwise` を直す)
- 直す文書: `docs/spec/animal-states-spec.md`(体制のコマンドの受理)、`docs/spec/api-spec.md`(拒否の理由の一覧、`GET /players/{id}/actions`)、`docs/cli-how-to-play.md`(`l`・`L` の行を消し、Actions ページを足す)、`keymap.py`・`commands.py` の docstring

## 段階
- **8a**: `check_command` の判定の追加、失敗の記憶の扱い、実行側の整理、既存テストの修正。全テストを通す
- **8b**: `GET /players/{id}/actions` と、そのテスト(`check_command` との一致)
- **8c**: CLI の Actions ページ(パネルの `intercepts`、数字キー、3 秒ごとの取得、結果の表示)
- **8d**: `l`・`L` の撤去、拒否の表示の変更、端末の大きさのテスト、擬似端末での一連の操作の確認
- **8e**: 文書、索引(`1_00_overview.md`・`TODO.md`)、`8_commit_message_actions_page.md`

## 完了条件(案)
- `_` で Actions ページが開閉し、`1`〜`9` に対応する action が、番号つきで出る。数字キーで実行され、結果が出る。取れない action は、薄く出る。他のキーは、ゲームに通る
- `l`・`L` の仮のホットキーが外れ、同じ action が Actions ページから取れる
- 上の表の 5 つの場面で、コマンドが理由を付けて拒否され(`command_rejected`)、`GET /players/{id}/actions` でも、同じ理由で `available: false` になる
- `GET /players/{id}/actions` の `available`・`reason` が、`check_command` の結果と一致する(本人のみ。死亡中は 409)
- `eat`・`drink` の失敗の記憶が、今と同じに残る(記憶のテストで確認)
- 割り当ての表を差し替えると、ページの表示と、数字キーの動作が変わる(カスタマイズの余地)
- 端末の大きさのテスト(行数・幅。狭い端末の全面表示を含む)に、Actions ページを加えて通る。キーの表との一致のテスト。擬似端末での一連の操作が通る

## 範囲外
- 番号と action の対応のカスタマイズ(設定の画面・保存)
- 新しい action の追加(順次、別の issue で、割り当ての表に足す)
- `move` の壁・水の判定(上記。TODO に足す)

## 実装結果(2026-12-24)
- **8a `check_command` の見直し**: `core/commands.py` の `check_command` に、`already`(すでにその体制の `sleep` など・休憩中の `rest`)・`not_in_stance`(体制でないときの `cancel_*`)・`no_prey`・`no_water` を追加(今までの判定の後ろ)。`Animal.prey_here`(副作用なし)を切り出し、`eat_here` も使う。`Region._apply_command` は、`no_prey`・`no_water` で拒否したとき、失敗の経験を記憶に残す(`FAILURE_MEMORIES`。今までと同じ記憶)。実行側の `no_prey`・`no_water` の分岐は消し、判定は `check_command` の 1 か所にした。`eat_here`・`drink` の挙動(NPC の自動の捕食・飲水)は変えていない。issue 6 のテスト 2 件(連打した `sleep`・体制でないときの `cancel_sleep`)を、新しい仕様に直した
- **8b API**: `GET /players/{id}/actions`(`api/main.py`)、`World.player_actions`、`commands.action_entries`・`action_label`(表示名 `ACTION_LABELS`、`move` は `Move north` など)。各要素に **`args` を追加**(plan では `name` だけだったが、`move` の 4 方向を区別するため)。`respawn` は含めない(`LISTED_EXCLUDE`)
- **8c CLI の Actions ページ**: `pages.ActionsPage`(`_` で開閉。数字キーで実行し、開いたまま。結果は `Sent: Sleep`、拒否はイベントで届いた理由に置き換わる。取れない action は薄く、色なしは `(unavailable: 理由)`)。パネルの仕組みに `intercepts` を追加(数字キーだけページが使い、他のキーはゲームに通す)。割り当ての表 `keymap.ACTION_SLOTS`(`1` = sleep、`2` = cancel_sleep)。一覧の取得は `Session.refresh_actions_if_due`(開いたとき・自分に関するイベントの後(最短 0.3 秒)・3 秒ごと。閉じている間は取らない)。**取れない表示の action も、数字キーで送る**(一覧は最大 3 秒古く、判定はサーバ。拒否の理由が出る)
- **8d 仮のホットキーの撤去と確認**: `l`・`L` を外した(`_:actions` を足すと最下行が長くなり、幅のテストが落ちたため、8c で前倒し)。拒否の表示の案内は、割り当ての表から作る(`keymap.key_hint`。`press _ then 2 to cancel`)。`already`・`not_in_stance` の表示文(`view.REASON_TEXT`)。端末の大きさのテストに Actions ページを追加。**擬似端末での確認**(実サーバ、100 × 30 と 50 × 24): `_` → `1`(体制に入る。一覧が `Sleep (already)` に変わる)→ `1`(`already`)→ `w`(`blocked by Ready to sleep (press _ then 2 to cancel)`)→ `2`(解除)→ `2`(`nothing to cancel`)→ `_`(閉じる)→ `l`(何も起こらない)。期待どおり
- **8e 文書**: `animal-states-spec.md` §4.2・§4.3、`api-spec.md`(新しい API・拒否の理由・互換性)、`spec.md`、`cli-how-to-play.md`、索引、TODO(C-8 を完了に、G-48 `move` の受理の判定を追加)
- **テスト**: サーバ 4 件(`test_player_actions_api.py`。一覧の形・`check_command` との一致・体制での変化・認証と 409)と、`test_state.py` の 2 件を追加。CLI は、Actions ページ(開閉・数字キー・薄い表示・空の番号・他のキーを通す)・割り当ての表の差し替え・サーバとの一連の流れ・キーの案内。**全体のテスト 373 件が通る**
- **残る課題**: 番号の割り当てのカスタマイズ(設定の画面・保存)、`move` の受理の判定(G-48)、新しい action の割り当て(順次)
