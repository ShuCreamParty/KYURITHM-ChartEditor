# KYURITHM 譜面エディタ — Claude 向けメモ

音楽ゲーム KYURITHM（Unity）の譜面を作る Web エディタ。出力した JSON をゲームがそのまま読み込む。

- ゲーム本体: 別の非公開リポジトリ（手元の場所は `CLAUDE.local.md`。ゲームの仕様はその `README.md`）
- 公開先: https://shucreamparty.github.io/KYURITHM-ChartEditor/ （GitHub Pages。`.github/workflows/pages.yml` が main への push と Release の公開のたびに組み立てて公開する）

## このリポジトリの決まり

- **このリポジトリは公開。push すると公開中のサイトがそのまま変わる。** push は頼まれたときだけ
- **コミットの作者・コミッターは GitHub の noreply アドレス（`…@users.noreply.github.com`）だけにする。** 個人のメールアドレスや本名を、コミット・ファイルに入れない
  - clone したら一度 `git config core.hooksPath .githooks` を実行する（`.githooks/pre-commit` が noreply 以外のアドレスでのコミットを止める）
  - 公開のときも Actions が全部のコミットを調べ、noreply 以外があれば公開を止める
- コミットメッセージは日本語で、何が変わったかを短く書く（例: `スライドの曲がり方をゲームの形に合わせる`）
- 確認は、このフォルダで `python -m http.server 8000` を動かして http://localhost:8000 を開いてもらう

## 構成

- `index.html`: 画面の HTML。見た目は `css/editor.css`、動きは `js/` の各ファイル
- `js/`: ビルドなしの普通の `<script>` で、`index.html` に書いた順に読み込む。すべてのファイルが同じグローバルの変数・関数を共有する（後のファイルが前のファイルの定数を使う）。ファイルを足したら `index.html` の読み込み順にも足す。`main.js` は初期化なので最後
  - `core.js` 定数・キャンバス・AudioContext ／ `note-sound.js` ノーツ音 ／ `state.js` 編集中の状態・自動保存・設定 ／ `timeline.js` BPM・tick と秒の変換・判定点・ノーツ数・拍子 ／ `edit.js` 音量・元に戻す・分岐 ／ `load.js` 読み込み・ズーム・エラーチェック ／ `render.js` 描画 ／ `context-menu.js` 当たり判定・右クリックメニュー・BPM と拍子の線の値の入力欄 ／ `note-edit.js` ノーツの配置・移動・幅・コピー・複製・反転（マウス・キー・コマンドの共通処理）／ `mouse.js` マウスとキー操作 ／ `pointer-guide.js` 置く前のノーツの半透明の表示と位置の文字 ／ `console.js` コンソールのコマンド ／ `palette.js` パレット ／ `playback.js` 再生・再生速度・ループ ／ `export.js` 一時保存・書き出し（`buildChartData` が書き出す譜面を作る）／ `settings.js` 設定画面のタブとプレビューの設定 ／ `preview.js` プレビュー ／ `command-bar.js` コマンド欄（候補・履歴・結果の表示）／ `shortcuts.js` ショートカットの一覧・キー操作を止める判定・ヘルプ ／ `tooltip.js` すぐ出るツールチップ（`data-tooltip` と `title`）／ `file-drop.js` ウィンドウへのファイルのドロップ（楽曲・譜面を見分けて今の読み込み関数を呼ぶ）／ `main.js` 初期化
  - 直すときは、関係するファイルだけを読む（全部を読まない）
  - 編集中の譜面と設定は localStorage、音源は IndexedDB に保存する（`triggerAutoSave` / `saveAudioBackup` / `saveEditorPrefs`）。オートセーブ（設定の「エディタ」タブ、初期値 ON）が OFF のときは、保存（Ctrl+S）のときだけ譜面を書く（`writeChartBackup`）
  - 取り消し（Undo）は、ノーツ・基本 BPM・オフセットをまとめて 1 件で記録する（`edit.js` の `chartSnapshot`）。譜面を変える処理は、変える前に `saveState()` を呼ぶ。コマンドは `executePipelineCommands` が実行の前後を比べ、`|` でつないだ分を 1 件にまとめる（変えないコマンドは記録しない）。分割数・拡大率・譜面速度は表示の設定なので記録しない
  - 譜面を変えたら `invalidateBpmCache()`（または `markChartChanged()`）を呼ぶ。エラーは、その後の描画で 1 回だけ調べ直す（`load.js` の `checkErrors`）
  - ノーツを置く処理は `note-edit.js` の `placeNote` / `placeMid` を通す（同じ所に重ねて置かず、今あるノーツを選ぶ）
  - 保存の状態（保存済み / 未保存 / 保存できません）は `renderSaveStatus`。音量・ノーツ幅・見ていた位置は `saveEditorPrefs`
  - 選択に効くコマンドは `SELECTION_COMMANDS` に足す（何も選んでいなければ実行しない。全体に使うなら `SELECT *`）
  - キャンバスの大きさは `viewWidth` / `viewHeight`（CSS の px）を使う。`canvas.width` は画面の倍率を掛けた値
  - 左下のコマンド欄でコマンドを打てる（`/` か Ctrl+K で入力へ、Esc で戻る）。コマンドを足したら `console.js` の `COMMAND_DEFS`（候補とヘルプの一覧のもと）と `executeSingleCommand` の両方に足す。昔の名前は `aliases` に残して互換を保つ
  - ショートカットは `shortcuts.js` の `SHORTCUTS` に書く（ヘルプ・ボタンのツールチップ・パレットのキー表示はここから作る）。キーの処理を足すときは、エディタのキー操作を止める判定 `isEditorKeyBlocked()` を通す
  - 譜面の書き出しは `exportData`
- `.github/workflows/pages.yml`: `index.html`・`css/`・`js/` と、最新の Release に付いた `preview.zip`（ゲームの WebGL 版。公開時に `preview/` に展開する）を合わせて GitHub Pages に公開する。サイトのファイルやフォルダを増やしたら、ここでコピーするものにも足す
- 見た目の決まり: 色は `css/editor.css` 先頭の変数（`--bg-*` `--text-*` `--accent` `--danger` など）だけを使う。差し色は青 1 色。ノーツの色（`NOTE_COLORS` とパレットの絵）はゲームに合わせた別物なので変数にしない
- 画面に説明文を常に出さない。補足はツールチップ（`data-tooltip`。設定では「?」）に入れる。`tooltip.js` が出す（「?」と項目名はすぐ、ほかは少し待ってから）。ツールチップは、ショートカットのキーやアイコンだけのボタンなど、見て分からないものにだけ付ける（ラベルで分かるボタンには付けない）
- 右サイドバーはスクロールさせない（どの高さでも収まるように。低い画面では余白を詰める。エラーが多いときはエラー欄の中だけスクロール）
- 表記は日本語（BPM / Offset など、英語の方が通じる所だけ英語）。青の塗りは「再生」だけにし、ほかのボタンは枠だけにする
- 再生: 「最初から」（Shift+Space）は 1 小節前から。最後まで再生して自動で止まったあと、動かさずにもう一度再生すると最初から（`playback.js` の `playbackEndedScrollY`）
- 再生速度（25 / 50 / 75 / 100%）は楽曲も同じ割合で遅くする（音の高さも下がる）。再生中の時刻は `getPlayingSongTime` / `getPlayingTick` から取る。ループは ON / OFF だけを画面に置き、範囲（`loopRange`、小節単位。譜面にも設定にも保存しない）は、左の小節番号の欄をなぞる・範囲の線を動かす・小節番号を打つ、のどれでも決められる（`playback.js` の `hitLoop` / `updateLoopDrag` / `setLoopBar`）。再生中に変えられるのは速さ・ループの ON / OFF と小節番号・音量だけ
- 設定画面は左のタブで種類を選び、どのタブも同じ幅・1 列。ON/OFF だけの設定はトグルスイッチ、複数の選択肢はセグメント
- プレビュー: エディタの「プレビュー」で、ゲームの WebGL 版（`preview/`）に編集中の譜面を渡して動かす。始める前に基本の設定を出す（設定画面で出さないようにできる。初回の読み込みのときは必ず出す）
  - プレビューの設定（`PREVIEW_SETTING_DEFS`）はゲームの選曲画面の設定と同じ項目・範囲にする（`mode` / `startFrom` / 再生速度 `speedPercent` はプレビューだけ）
  - ゲームに渡す設定は `getPreviewGameSettings()`（`mode` / `speedPercent` / `hiSpeed` / `songOffsetMs` / `judgeOffsetMs` / `display` / `input`。`input.retryKey` はやり直しのキー Shift+R）。保存の形（`previewSettings`）とは分けておく
  - テストプレイのキー: 32 レーンを分割数（4 / 8 / 16。32 を割り切れる数だけ）で均等に分け、左から 1 キーずつ受け持つ。キーは `KeyboardEvent.code` で分割数ごとに保存。Esc と F キーは割り当てない（F キーはゲームの運営用）。キーの入力待ち中は `settings.js` の keydown（capture）だけが受け取る
  - ゲームとのやりとり（`PreviewBridge` の `StartPreview` / `StopPreview` / `SetPreviewSpeed`、ゲームからの `window.kyurithmPreview.onEvent`、`preview/manifest.json` の形）は `js/preview.js` の先頭に書いてある。変えたらゲーム側も直す
- プレビュー（WebGL 版）の更新: Unity で書き出した `preview.zip` を、GitHub の Releases で新しいリリースに付けて公開する。WebGL のファイルは git に入れない
  - すでに公開したコミットのままリリースすると、Actions は成功してもサイトが差し替わらない（GitHub Pages が同じコミットの公開を新しいものとして扱わないため）。リリースしてから main に何かプッシュする。公開後は `preview/manifest.json` の `version` で確かめる

## ゲームと合わせておくもの

譜面 JSON の形式はこのエディタの出力が正。ゲーム側（`Assets/Scripts/GamePlay/` の `ChartData` / `NoteManager` / `JudgeManager` / `LongNote` など）と次をそろえる。**どちらかを変えたら、もう一方と、`SPEC` コマンドの説明（`NOTE_SPECS`）も直す。**

- 総ノーツ数の数え方（`getNoteCounts`。書き出すときに `meta.totalNotes` に入り、ゲームは読み込み時に自分の数え方と比べて警告を出す）
- 時間とレーン: 1小節 = 1920tick、1拍 = 480tick、`lane` 0〜31 と `width`
- スライドの判定間隔（その位置の BPM で決まる）・曲がり方（直線・内曲がり・外曲がり）・分岐（付き先の `parentMidId` は中間の id か、親の始点・終点の `'start'` / `'end'`。接続点は親の点として判定し、ゲームでは表示も判定もしない。ゲームの `NoteManager.CreateSlide`）
- 判定なしの中間（`noJudge`。表示・判定・音・ノーツ数なし。一定間隔の判定点を数え直さない。`getSlideJudgePoints` とゲームの `NoteManager.SlideCheckpointTicks`）
- なくした始点・終点（エディタの中では `startNoJudge` / `endNoJudge`、出力では `sections` の先頭の `from`・最後の `to` の `noJudge`。表示・判定・音・ノーツ数なし。帯と一定間隔の判定点はそのまま。ゲームの `NoteManager.CreateSlide`）
- スライドの判定点の位置（選んだスライドについて `JUDGE` コマンドで表示する内容 = `formatSlideJudgeReport`）
- BPM 変更の扱い（ノーツが来る秒だけが変わり、流れる速さは一定）
- 拍子変更の扱い（線の位置から新しい小節が始まる。小節線の位置だけが変わる。`forEachBar` とゲームの `NoteManager.BarStartTicks`）
- ノーツの位置と帯の幅（ノーツは中心が時刻の位置。帯の幅はノーツの幅と同じ。`draw` とゲームの `Note` / `Hold` / `LongNote`）
- ノーツの見た目（色・太さ・角の丸み・縁。`NOTE_COLORS` / `NOTE_STYLE` とゲームのマテリアル・`NoteManager`）とノーツ音（`NOTE_VOICES` とゲームの `TapSound`）
