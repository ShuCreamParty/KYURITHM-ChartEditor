// 当たり判定・BPM と拍子の線の編集・右クリックメニュー・削除

// ===== 当たり判定 =====
// マウス位置をレーンと分割数でスナップした tick に直す
function getGridPos(e) {
  const rect = canvas.getBoundingClientRect();
  const mouseX = e.clientX - rect.left;
  const mouseY = e.clientY - rect.top;

  const laneAreaWidth = rect.width - (LANE_OFFSET_X * 2);
  const laneWidth = laneAreaWidth / TOTAL_LANES;
  const split = parseInt(document.getElementById('splitSelect').value);
  const snapInterval = BASE_TICKS / split;
  const effHeight = getEffectiveBarHeight();

  const lane = Math.max(0, Math.min(TOTAL_LANES - 1, Math.floor((mouseX - LANE_OFFSET_X) / laneWidth)));
  const rawTick = ((viewHeight - mouseY + scrollY) / effHeight) * BASE_TICKS;
  const tick = snapTick(rawTick, snapInterval);

  return { lane, tick, mouseX, mouseY, laneWidth };
}

// つかめる上下の範囲(px)。ツールを選んでいて線の間隔が狭いときは、隣の線に置けるように狭める
const HIT_RANGE = 10;
const MIN_HIT_RANGE = 3;

function getHitRange() {
  if (!currentTool) return HIT_RANGE;
  const gap = (getSnapStep() / BASE_TICKS) * getEffectiveBarHeight();
  return clampNumber(gap / 2, MIN_HIT_RANGE, HIT_RANGE);
}

// マウスの下にあるノーツと、つかんだ所を返す。handle は left / right / move
// いくつか重なるときは、縦に近いもの → 選択中のもの → 横がちょうど上にあるもの → 後から置いたもの の順に選ぶ
function hitTest(mouseX, mouseY) {
  const laneAreaWidth = viewWidth - (LANE_OFFSET_X * 2);
  const laneWidth = laneAreaWidth / TOTAL_LANES;
  const effHeight = getEffectiveBarHeight();
  const range = getHitRange();
  let best = null;

  const consider = (note, part, midId, lane, width, tick) => {
    const y = viewHeight - ((tick / BASE_TICKS) * effHeight - scrollY);
    const dy = Math.abs(mouseY - y);
    if (dy > range) return;
    const x = LANE_OFFSET_X + lane * laneWidth;
    const w = width * laneWidth;
    const inside = mouseX >= x && mouseX <= x + w;
    // 端の丸はノーツの外側に 10px、内側は細いノーツでも真ん中をつかめる幅にする
    const inner = Math.min(8, w * 0.3);
    let handle = null;
    if (mouseX >= x - 12 && mouseX <= x + inner) handle = 'left';
    else if (mouseX >= x + w - inner && mouseX <= x + w + 12) handle = 'right';
    else if (inside) handle = 'move';
    if (!handle) return;

    const rank = [Math.round(dy), selectedInfoList.some(s => s.note === note) ? 0 : 1, inside ? 0 : 1];
    const diff = best ? rank.map((v, i) => v - best.rank[i]).find(d => d !== 0) : -1;
    if (diff < 0) best = { rank, hit: { note, mode: 'part', part, midId, handle } };
  };

  for (let i = notes.length - 1; i >= 0; i--) {
    const n = notes[i];
    if (n.type === 'tap' || n.type === 'hold') {
      consider(n, 'body', undefined, n.lane, n.width, n.tick);
    } else if (n.type === 'slide' && n.endTick > n.startTick) {
      (n.intermediates || []).forEach(m => consider(n, 'mid', m.id, m.lane, m.width, m.tick));
      const isBranch = n.parentId && n.parentMidId; // 分岐の接続点は親の点をつかむ
      if (!(isBranch && n.branchType === 'end')) consider(n, 'start', undefined, n.startLane, n.startWidth, n.startTick);
      if (!(isBranch && n.branchType === 'start')) consider(n, 'end', undefined, n.endLane, n.endWidth, n.endTick);
    }
  }
  if (best) return best.hit;

  // BPM・拍子の線はレーン全幅にあるので、ノーツを優先して判定幅も狭くする
  let line = null, lineDistance = Math.min(5, range);
  for (let i = notes.length - 1; i >= 0; i--) {
    const n = notes[i];
    if (!isLineNote(n)) continue;
    const y = viewHeight - ((n.tick / BASE_TICKS) * effHeight - scrollY);
    const dy = Math.abs(mouseY - y);
    if (line ? dy < lineDistance : dy <= lineDistance) {
      line = n;
      lineDistance = dy;
    }
  }
  if (line) return { note: line, mode: 'part', part: 'body', handle: 'move' };

  // 全体選択中のスライドは、分岐を含めた枠の中ならつかめる
  for (let i = notes.length - 1; i >= 0; i--) {
    const n = notes[i];
    const isSelAll = selectedInfoList.some(s => s.note === n && s.mode === 'all');
    if (isSelAll) {
      const root = getRootNote(n);
      const tree = getTreeNotes(root);

      let allNodes = [];
      tree.forEach(tn => {
        if (tn.type === 'slide') {
          allNodes.push({ lane: tn.startLane, width: tn.startWidth, tick: tn.startTick });
          allNodes.push({ lane: tn.endLane, width: tn.endWidth, tick: tn.endTick });
          if (tn.intermediates) {
            tn.intermediates.forEach(m => allNodes.push({ lane: m.lane, width: m.width, tick: m.tick }));
          }
        } else {
          allNodes.push({ lane: tn.lane, width: tn.width, tick: tn.startTick !== undefined ? tn.startTick : tn.tick });
          if (tn.endTick !== undefined) {
            allNodes.push({ lane: tn.lane, width: tn.width, tick: tn.endTick });
          }
        }
      });

      if (allNodes.length > 0) {
        const minL = Math.min(...allNodes.map(nd => nd.lane));
        const maxR = Math.max(...allNodes.map(nd => nd.lane + nd.width));
        const minTick = Math.min(...allNodes.map(nd => nd.tick));
        const maxTick = Math.max(...allNodes.map(nd => nd.tick));

        const sy = viewHeight - ((minTick / BASE_TICKS) * effHeight - scrollY);
        const ey = viewHeight - ((maxTick / BASE_TICKS) * effHeight - scrollY);

        const fx = LANE_OFFSET_X + minL * laneWidth - 6;
        const fw = (maxR - minL) * laneWidth + 12;
        const fy = ey - 8;
        const fh = (sy - ey) + 16;

        if (mouseX >= fx && mouseX <= fx + fw && mouseY >= fy && mouseY <= fy + fh) {
          return { note: n, mode: 'all', handle: 'move' };
        }
      }
    }
  }

  return null;
}

// ダブルクリック: スライドは分岐ごと全体選択、BPM・拍子の線は値をその場で編集
canvas.addEventListener('dblclick', (e) => {
  if (isPlaying) return;
  const { mouseX, mouseY, tick } = getGridPos(e);
  const hit = hitTest(mouseX, mouseY);

  if (hit && hit.note.type === 'slide') {
    const root = getRootNote(hit.note);
    selectedInfoList = getTreeNotes(root).map(note => ({ note, mode: 'all' }));
    draw();
    return;
  }
  // 線と線の間で押したときは、吸い付いた先に置かれた線を開く
  const line = hit ? hit.note : notes.find(n => n.type === currentTool && isLineNote(n) && n.tick === tick);
  if (line && isLineNote(line)) openLineEditor(line);
});

// ===== BPM・拍子の線の値の編集 =====
let lineEditor = null; // { input, note }

function openLineEditor(note) {
  closeLineEditor(true);
  hideContextMenu();
  const isBpm = note.type === 'bpm';
  const input = document.createElement('input');
  input.type = 'text';
  input.className = `line-editor ${note.type}`;
  input.value = isBpm ? note.bpm : `${note.numerator}/${note.denominator}`;
  input.dataset.tooltip = isBpm ? 'BPM（Enter で決定）' : `拍子。例: 3/4（分母は ${SIGNATURE_DENOMINATORS.join('・')}）`;
  const y = viewHeight - ((note.tick / BASE_TICKS) * getEffectiveBarHeight() - scrollY);
  input.style.top = `${clampNumber(y - 26, HEADER_HEIGHT + 2, viewHeight - 30)}px`;
  input.style.left = `${isBpm ? LANE_OFFSET_X + 4 : viewWidth - LANE_OFFSET_X - 84}px`;

  input.addEventListener('keydown', (e) => {
    e.stopPropagation(); // Esc で選択まで解除しない
    if (e.isComposing) return;
    if (e.key === 'Enter') { if (commitLineEditor()) closeLineEditor(false); }
    else if (e.key === 'Escape') closeLineEditor(false);
  });
  input.addEventListener('blur', () => closeLineEditor(true));
  document.getElementById('editor-container').appendChild(input);
  lineEditor = { input, note };
  input.focus();
  input.select();
}

// commit: 入力中の値を反映してから閉じる
function closeLineEditor(commit) {
  if (!lineEditor) return;
  if (commit) commitLineEditor();
  const { input } = lineEditor;
  lineEditor = null; // 消すときの blur でもう一度呼ばれても何もしない
  input.remove();
}

// 使えない値なら知らせて false を返す
function commitLineEditor() {
  const { input, note } = lineEditor;
  if (!notes.includes(note)) return true;
  if (note.type === 'bpm') {
    const bpm = Number(input.value);
    if (!(bpm > 0 && Number.isFinite(bpm))) {
      showNotification('BPM は 0 より大きい数値で入力してください');
      return false;
    }
    if (bpm === note.bpm) return true;
    saveState();
    note.bpm = bpm;
  } else {
    const signature = parseSignature(input.value);
    if (!signature) {
      showNotification(`拍子は「3/4」の形で入力してください。分母は ${SIGNATURE_DENOMINATORS.join('・')}`);
      return false;
    }
    if (signature.numerator === note.numerator && signature.denominator === note.denominator) return true;
    saveState();
    note.numerator = signature.numerator;
    note.denominator = signature.denominator;
  }
  invalidateBpmCache();
  draw();
  return true;
}

function editLineNoteById(noteId) {
  const note = notes.find(n => String(n.id) === String(noteId));
  if (note) openLineEditor(note);
}

// ===== 右クリックメニュー =====
// 新しく置く拍子変更線。初期値はその位置の拍子
function createSignatureNote(tick) {
  const current = getSignatureAtTick(tick);
  return { id: Date.now() + Math.random(), type: 'signature', tick, numerator: current.numerator, denominator: current.denominator };
}

function isContextMenuOpen() {
  return document.getElementById('custom-context-menu').style.display === 'block';
}

function hideContextMenu() {
  document.getElementById('custom-context-menu').style.display = 'none';
}

// 画面からはみ出さない位置に出す
function showContextMenu(html, x, y) {
  const menuEl = document.getElementById('custom-context-menu');
  menuEl.innerHTML = html;
  menuEl.style.display = 'block';
  menuEl.style.left = `${Math.max(4, Math.min(x, window.innerWidth - menuEl.offsetWidth - 4))}px`;
  menuEl.style.top = `${Math.max(4, Math.min(y, window.innerHeight - menuEl.offsetHeight - 4))}px`;
}

// 子メニューが右や下にはみ出すときは、左や上へずらす
function placeSubmenu(sub) {
  sub.style.left = '100%';
  sub.style.right = 'auto';
  sub.style.top = '0';
  const r = sub.getBoundingClientRect();
  if (r.right > window.innerWidth - 4) {
    sub.style.left = 'auto';
    sub.style.right = '100%';
  }
  if (r.bottom > window.innerHeight - 4) sub.style.top = `${window.innerHeight - 4 - r.bottom}px`;
}

document.getElementById('custom-context-menu').addEventListener('mouseover', (e) => {
  const item = e.target.closest('.has-submenu');
  const sub = item && item.querySelector(':scope > .submenu');
  if (sub && !sub.contains(e.target)) placeSubmenu(sub);
});

canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (isPlaying) return;

  const { mouseX, mouseY } = getGridPos(e);
  const hit = hitTest(mouseX, mouseY);

  if (hit) {
    const isAlreadySelected = selectedInfoList.some(s => s.note === hit.note);
    if (!isAlreadySelected) {
      if (hit.mode === 'all' && hit.note.type === 'slide') {
        const root = getRootNote(hit.note);
        selectedInfoList = getTreeNotes(root).map(note => ({ note, mode: 'all' }));
      } else {
        selectedInfoList = [{ note: hit.note, mode: hit.mode, part: hit.part, midId: hit.midId }];
      }
      draw();
    }

    let menuHTML = '';
    const note = hit.note;
    const hasAllSelection = selectedInfoList.some(s => s.mode === 'all');
    const hasMultipleSelection = selectedInfoList.length > 1;

    if (hasAllSelection || hasMultipleSelection) {
      menuHTML += `
            <div class="menu-item" onclick="ctxMenuAction('flip')">左右反転 F</div>
            <div class="menu-item" onclick="ctxMenuAction('flipV')">上下反転 Shift+F</div>
            <div class="menu-separator"></div>
            <div class="menu-item" onclick="duplicateToNextBar()">次の小節へ複製 Ctrl+D</div>
            <div class="menu-item" onclick="ctxMenuAction('copy')">コピー Ctrl+C</div>
            <div class="menu-item" onclick="ctxMenuAction('cut')">切り取り Ctrl+X</div>
            <div class="menu-item" onclick="ctxMenuAction('delete')">削除 Delete</div>
          `;
    } else if (note.type === 'bpm') {
      menuHTML += `<div class="menu-item" onclick="editLineNoteById('${note.id}')">BPM値を変更 現在 ${note.bpm || 120}</div>`;
      menuHTML += `<div class="menu-separator"></div>`;
      menuHTML += `<div class="menu-item" onclick="ctxMenuAction('delete')">削除 Delete</div>`;
    } else if (note.type === 'signature') {
      menuHTML += `<div class="menu-item" onclick="editLineNoteById('${note.id}')">拍子を変更 現在 ${note.numerator}/${note.denominator}</div>`;
      menuHTML += `<div class="menu-separator"></div>`;
      menuHTML += `<div class="menu-item" onclick="ctxMenuAction('delete')">削除 Delete</div>`;
    } else if (hit.mode === 'part') {
      if (note.type === 'tap') {
        menuHTML += `<div class="menu-item" onclick="ctxMenuAction('convert_hold')">HOLD に変換</div>`;
        menuHTML += `<div class="menu-separator"></div>`;
        menuHTML += `<div class="menu-item" onclick="ctxMenuAction('copy')">コピー Ctrl+C</div>`;
        menuHTML += `<div class="menu-item" onclick="ctxMenuAction('cut')">切り取り Ctrl+X</div>`;
        menuHTML += `<div class="menu-item" onclick="ctxMenuAction('delete')">削除 Delete</div>`;
      } else if (note.type === 'hold') {
        menuHTML += `<div class="menu-item" onclick="ctxMenuAction('convert_tap')">TAP に変換</div>`;
        menuHTML += `<div class="menu-separator"></div>`;
        menuHTML += `<div class="menu-item" onclick="ctxMenuAction('copy')">コピー Ctrl+C</div>`;
        menuHTML += `<div class="menu-item" onclick="ctxMenuAction('cut')">切り取り Ctrl+X</div>`;
        menuHTML += `<div class="menu-item" onclick="ctxMenuAction('delete')">削除 Delete</div>`;
      } else if (note.type === 'slide') {
        const nextSections = getNextSectionsFromPart(note, hit.part, hit.midId);

        if (nextSections.length === 1) {
          const sec = nextSections[0];
          menuHTML += `
                <div class="menu-item has-submenu" onclick="toggleSubmenu(event)">曲がり方変更
                  <div class="submenu">
                    <div class="menu-item" onclick="setCurveForSection('linear', '${sec.noteId}', ${sec.sectionIndex})">直線</div>
                    <div class="menu-item" onclick="setCurveForSection('in_curve', '${sec.noteId}', ${sec.sectionIndex})">内曲がり</div>
                    <div class="menu-item" onclick="setCurveForSection('out_curve', '${sec.noteId}', ${sec.sectionIndex})">外曲がり</div>
                  </div>
                </div>`;
        } else if (nextSections.length > 1) {
          const buildCurvesMenuForSection = (sec) => {
            return `
                  <div class="menu-item" onclick="setCurveForSection('linear', '${sec.noteId}', ${sec.sectionIndex})">直線</div>
                  <div class="menu-item" onclick="setCurveForSection('in_curve', '${sec.noteId}', ${sec.sectionIndex})">内曲がり</div>
                  <div class="menu-item" onclick="setCurveForSection('out_curve', '${sec.noteId}', ${sec.sectionIndex})">外曲がり</div>
                `;
          };
          const sectionsSubmenu = nextSections.map(sec => `
                <div class="menu-item has-submenu" onclick="toggleSubmenu(event)">${sec.label}
                  <div class="submenu">${buildCurvesMenuForSection(sec)}</div>
                </div>
              `).join('');

          menuHTML += `
                <div class="menu-item has-submenu" onclick="toggleSubmenu(event)">曲がり方変更
                  <div class="submenu">${sectionsSubmenu}</div>
                </div>`;
        }

        if (hit.part === 'mid' && hit.midId !== undefined) {
          const midObj = note.intermediates.find(m => m.id === hit.midId);
          if (midObj) {
            const canAddStart = getBranchCountForMid(note.id, midObj.id, 'start') < MAX_BRANCHES_PER_DIRECTION;
            const canAddEnd = getBranchCountForMid(note.id, midObj.id, 'end') < MAX_BRANCHES_PER_DIRECTION;

            if (canAddStart || canAddEnd) {
              let branchSubmenu = '';
              if (canAddStart) {
                branchSubmenu += `<div class="menu-item" onclick="addBranchByMenu('${midObj.id}', 'start')">始点を追加</div>`;
              }
              if (canAddEnd) {
                branchSubmenu += `<div class="menu-item" onclick="addBranchByMenu('${midObj.id}', 'end')">終点を追加</div>`;
              }

              menuHTML += `
                    <div class="menu-item has-submenu" onclick="toggleSubmenu(event)">分岐を追加
                      <div class="submenu">${branchSubmenu}</div>
                    </div>`;
            }
          }
          if (midObj) {
            menuHTML += `<div class="menu-item" onclick="ctxMenuAction('toggle_mid_judge')">${midObj.noJudge ? '判定ありにする' : '判定なしにする'}</div>`;
          }
          menuHTML += `<div class="menu-separator"></div>`;
          menuHTML += `<div class="menu-item" onclick="ctxMenuAction('copy')">スライドをコピー Ctrl+C</div>`;
          menuHTML += `<div class="menu-item" onclick="ctxMenuAction('cut')">スライドを切り取り Ctrl+X</div>`;
          menuHTML += `<div class="menu-item" onclick="ctxMenuAction('delete')">この中間ノーツを削除 Delete</div>`;
        } else {
          const edge = SLIDE_EDGES[hit.part];
          const removed = !!note[edge.flag];
          // 始点からは奥へ伸びる分岐（終点を追加）、終点へは手前から合流する分岐（始点を追加）だけ
          const edgeBranchType = BRANCH_EDGES[hit.part].branchType;
          if (getBranchCountForMid(note.id, hit.part, edgeBranchType) < MAX_BRANCHES_PER_DIRECTION) {
            menuHTML += `<div class="menu-item" onclick="addBranchByMenu('${hit.part}', '${edgeBranchType}')">分岐を追加（${edgeBranchType === 'end' ? '終点' : '始点'}を追加）</div>`;
          }
          menuHTML += `<div class="menu-item" onclick="setSlideEdgeRemoved('${note.id}', '${hit.part}', ${!removed})">${edge.label}を${removed ? '戻す' : 'なくす'}</div>`;
          menuHTML += `<div class="menu-item" onclick="convertSlideEdgeToHold('${note.id}', '${hit.part}')">${edge.label}を HOLD に変換</div>`;
          menuHTML += `<div class="menu-item" onclick="ctxMenuAction('selectAll')">全体選択に切り替え</div>`;
          menuHTML += `<div class="menu-separator"></div>`;
          menuHTML += `<div class="menu-item" onclick="ctxMenuAction('copy')">スライドをコピー Ctrl+C</div>`;
          menuHTML += `<div class="menu-item" onclick="ctxMenuAction('cut')">スライドを切り取り Ctrl+X</div>`;
          menuHTML += `<div class="menu-item" onclick="ctxMenuAction('delete')">削除 Delete</div>`;
        }
      }
    } else {
      menuHTML += `
            <div class="menu-item" onclick="ctxMenuAction('flip')">左右反転 F</div>
            <div class="menu-item" onclick="ctxMenuAction('flipV')">上下反転 Shift+F</div>
            <div class="menu-separator"></div>
            <div class="menu-item" onclick="duplicateToNextBar()">次の小節へ複製 Ctrl+D</div>
            <div class="menu-item" onclick="ctxMenuAction('copy')">コピー Ctrl+C</div>
            <div class="menu-item" onclick="ctxMenuAction('cut')">切り取り Ctrl+X</div>
            <div class="menu-item" onclick="ctxMenuAction('delete')">削除 Delete</div>
          `;
    }

    showContextMenu(menuHTML, e.clientX, e.clientY);
  } else {
    showContextMenu(`
          <div class="menu-item" onclick="undo()">元に戻す Ctrl+Z</div>
          <div class="menu-item" onclick="redo()">やり直す Ctrl+Y</div>
          <div class="menu-separator"></div>
          <div class="menu-item" onclick="ctxMenuAction('paste')">貼り付け Ctrl+V</div>
          <div class="menu-item" onclick="ctxMenuAction('selectAllNotes')">すべて選択 Ctrl+A</div>
        `, e.clientX, e.clientY);
  }
});

document.addEventListener('click', hideContextMenu);

// 曲がり方を変えられる区間。中間からは、そこから出る終点分岐の区間も含めて左から番号を付ける
function getNextSectionsFromPart(note, part, midId) {
  let sections = [];

  if (part === 'start') {
    const nodes = [
      { lane: note.startLane, width: note.startWidth, tick: note.startTick },
      ...(note.intermediates || []),
      { lane: note.endLane, width: note.endWidth, tick: note.endTick }
    ].sort((a,b) => a.tick - b.tick);

    if (nodes.length > 1) {
      sections.push({
        noteId: note.id,
        sectionIndex: 0,
        lane: nodes[1].lane
      });
    }
    pushBranchFirstSections(sections, note.id, 'start');
  } else if (part === 'mid' && midId !== undefined && note.intermediates) {
    const currentMid = note.intermediates.find(m => m.id === midId);
    if (!currentMid) return [];
    note.intermediates.forEach((mid, index) => {
      if (mid.id === undefined) {
        mid.id = `mid-${note.id}-${index}`;
      }
    });

    const allNodes = [
      { id: '__start__', lane: note.startLane, width: note.startWidth, tick: note.startTick },
      ...note.intermediates,
      { id: '__end__', lane: note.endLane, width: note.endWidth, tick: note.endTick }
    ].sort((a,b) => a.tick - b.tick);

    const myIdx = allNodes.findIndex(nd => nd.id === currentMid.id);
    if (myIdx >= 0 && myIdx < allNodes.length - 1) {
      sections.push({
        noteId: note.id,
        sectionIndex: myIdx,
        lane: allNodes[myIdx + 1].lane
      });
    }

    pushBranchFirstSections(sections, note.id, currentMid.id);
  }

  sections.sort((a, b) => a.lane - b.lane);
  sections.forEach((s, idx) => {
    s.label = `${idx + 1}番目`;
  });

  return sections;
}

// 付き先（中間の id か 'start'）から奥へ伸びる分岐の最初の区間を sections に足す
function pushBranchFirstSections(sections, parentId, anchorId) {
  const childBranches = notes.filter(n => n.parentId === parentId && n.parentMidId === anchorId && n.branchType === 'end');
  childBranches.forEach(cb => {
    const cbNodes = [
      { lane: cb.startLane, width: cb.startWidth, tick: cb.startTick },
      ...(cb.intermediates || []),
      { lane: cb.endLane, width: cb.endWidth, tick: cb.endTick }
    ].sort((a,b) => a.tick - b.tick);

    if (cbNodes.length > 1) {
      sections.push({
        noteId: cb.id,
        sectionIndex: 0,
        lane: cbNodes[1].lane
      });
    }
  });
}

function toggleSubmenu(e) {
  e.stopPropagation();
  const item = e.currentTarget;
  const sub = item.querySelector(':scope > .submenu');
  if (sub) {
    const isVisible = sub.style.display === 'block';
    item.parentElement.querySelectorAll(':scope > .menu-item > .submenu').forEach(s => s.style.display = 'none');
    sub.style.display = isVisible ? 'none' : 'block';
    if (!isVisible) placeSubmenu(sub);
  }
}

function setCurveForSection(type, noteId, sectionIndex) {
  document.getElementById('custom-context-menu').style.display = 'none';
  const targetNote = notes.find(n => String(n.id) === String(noteId));
  if (targetNote && targetNote.type === 'slide') {
    saveState();

    const totalSections = (targetNote.intermediates ? targetNote.intermediates.length : 0) + 1;
    if (!Array.isArray(targetNote.sectionCurves)) {
      targetNote.sectionCurves = [];
    }
    for (let i = 0; i < totalSections; i++) {
      if (!targetNote.sectionCurves[i]) {
        targetNote.sectionCurves[i] = 'linear';
      }
    }
    targetNote.sectionCurves.length = totalSections;

    if (sectionIndex >= 0 && sectionIndex < totalSections) {
      targetNote.sectionCurves[sectionIndex] = type;
    }
    draw();
  }
}

// スライドの始点・終点をなくすと、判定・音・ノーツ数がなくなり、ゲームでは表示しない
// 出力では sections の先頭の from・最後の to に noJudge が付く。ゲームの NoteManager.CreateSlide と合わせる
const SLIDE_EDGES = {
  start: { label: '始点', flag: 'startNoJudge', lane: 'startLane', width: 'startWidth', tick: 'startTick' },
  end: { label: '終点', flag: 'endNoJudge', lane: 'endLane', width: 'endWidth', tick: 'endTick' },
};

function setSlideFlag(note, flag, on) {
  if (on) note[flag] = true;
  else delete note[flag];
}

function setSlideEdgeRemoved(noteId, part, removed) {
  const note = notes.find(n => String(n.id) === noteId);
  if (!note) return;
  saveState();
  setSlideFlag(note, SLIDE_EDGES[part].flag, removed);
  draw();
}

// 端をなくして、同じ位置に HOLD を置く
function convertSlideEdgeToHold(noteId, part) {
  const note = notes.find(n => String(n.id) === noteId);
  if (!note) return;
  const edge = SLIDE_EDGES[part];
  saveState();
  setSlideFlag(note, edge.flag, true);
  const hold = { id: Date.now() + Math.random(), type: 'hold', lane: note[edge.lane], width: note[edge.width], tick: note[edge.tick] };
  notes.push(hold);
  selectedInfoList = [{ note: hold, mode: 'part', part: 'body' }];
  draw();
}

function addBranchByMenu(midId, branchType) {
  document.getElementById('custom-context-menu').style.display = 'none';
  if (selectedInfoList.length === 1 && selectedInfoList[0].note.type === 'slide') {
    const slide = selectedInfoList[0].note;
    const mid = (slide.intermediates || []).find(m => String(m.id) === midId); // 属性から来るので文字列。元の id に戻す
    addBranch(slide, mid ? mid.id : midId, branchType);
  }
}

// ===== 削除とメニューの操作 =====
// 中間だけを選んでいればその中間と、そこから出る分岐を消す。それ以外は分岐ごと消す
function deleteSelectedNotes() {
  saveState();
  selectedInfoList.forEach(s => {
    const n = s.note;

    if (s.mode === 'part' && n.type === 'slide') {
      if (s.part === 'mid' && s.midId !== undefined) {
        n.intermediates.sort((a, b) => a.tick - b.tick);
        const targetMidIdx = n.intermediates.findIndex(m => m.id === s.midId);
        if (targetMidIdx >= 0) {
          const targetMid = n.intermediates[targetMidIdx];
          const childBranches = notes.filter(cb => cb.parentId === n.id && cb.parentMidId === targetMid.id);
          let allTreesToDelete = [];
          childBranches.forEach(cb => {
            allTreesToDelete = allTreesToDelete.concat(getTreeNotes(cb));
          });
          notes = notes.filter(x => !allTreesToDelete.includes(x));
          n.intermediates.splice(targetMidIdx, 1);
          if (n.sectionCurves && n.sectionCurves.length > 1) {
            n.sectionCurves.splice(targetMidIdx, 1);
          }
        }
      } else if (s.part === 'start' || s.part === 'end') {
        const treeToDelete = getTreeNotes(n);
        notes = notes.filter(x => !treeToDelete.includes(x));
      }
    } else {
      const treeToDelete = getTreeNotes(n);
      notes = notes.filter(x => !treeToDelete.includes(x));
    }
  });
  invalidateBpmCache();
  selectedInfoList = [];
}

function ctxMenuAction(type) {
  hideContextMenu();
  if (!['copy', 'cut', 'delete', 'paste'].includes(type)) saveState();

  if (type === 'delete') {
    deleteSelectedNotes();
  } else if (type === 'copy') {
    copySelection();
  } else if (type === 'cut') {
    cutSelection();
  } else if (type === 'paste') {
    pasteNotes();
  } else if (type === 'flip') {
    const targetSet = new Set();
    selectedInfoList.forEach(s => {
      if (s.note.type === 'slide') {
        getTreeNotes(getRootNote(s.note)).forEach(treeNote => targetSet.add(treeNote));
      } else {
        targetSet.add(s.note);
      }
    });

    targetSet.forEach(n => {
      if (n.type === 'tap' || n.type === 'hold') {
        n.lane = TOTAL_LANES - (n.lane + n.width);
      } else if (n.type === 'slide') {
        n.startLane = TOTAL_LANES - (n.startLane + n.startWidth);
        n.endLane = TOTAL_LANES - (n.endLane + n.endWidth);
        if (n.intermediates) n.intermediates.forEach(m => m.lane = TOTAL_LANES - (m.lane + m.width));
      }
    });
    selectedInfoList = Array.from(targetSet).map(n => ({ note: n, mode: 'all' }));
  } else if (type === 'flipV') {
    const targetSet = new Set();
    selectedInfoList.forEach(s => {
      if (s.note.type === 'slide') {
        getTreeNotes(getRootNote(s.note)).forEach(treeNote => targetSet.add(treeNote));
      } else {
        targetSet.add(s.note);
      }
    });
    // 分岐の付き先と向きが成り立たなくなるので、分岐のあるスライドは上下反転しない
    if (Array.from(targetSet).some(n => hasBranch(n))) {
      logConsole('Error: 分岐のあるスライドは上下反転できません。');
      showNotification('分岐のあるスライドは上下反転できません');
      draw();
      return;
    }

    let minT = Infinity, maxT = -Infinity;
    targetSet.forEach(n => {
      const t1 = n.tick !== undefined ? n.tick : n.startTick;
      const t2 = n.endTick !== undefined ? n.endTick : n.tick;
      minT = Math.min(minT, t1, t2);
      maxT = Math.max(maxT, t1, t2);
      if (n.intermediates) {
        n.intermediates.forEach(m => {
          minT = Math.min(minT, m.tick);
          maxT = Math.max(maxT, m.tick);
        });
      }
    });
    const midT = minT + maxT;

    targetSet.forEach(n => {
      if (n.type === 'tap' || n.type === 'hold' || isLineNote(n)) {
        n.tick = midT - n.tick;
      } else if (n.type === 'slide') {
        const oldST = n.startTick, oldET = n.endTick;
        n.startTick = midT - oldET;
        n.endTick = midT - oldST;
        const oldSL = n.startLane, oldSW = n.startWidth;
        n.startLane = n.endLane; n.startWidth = n.endWidth;
        n.endLane = oldSL; n.endWidth = oldSW;
        const oldStartRemoved = n.startNoJudge;
        setSlideFlag(n, 'startNoJudge', n.endNoJudge);
        setSlideFlag(n, 'endNoJudge', oldStartRemoved);


        if (n.sectionCurves) {
          n.sectionCurves = n.sectionCurves.map(c => {
            if (c === 'in_curve') return 'out_curve';
            if (c === 'out_curve') return 'in_curve';
            return c;
          }).reverse();
        }

        if (n.intermediates) {
          n.intermediates.forEach(m => m.tick = midT - m.tick);
          n.intermediates.sort((a, b) => a.tick - b.tick);
        }
      }
    });
    invalidateBpmCache();
    selectedInfoList = Array.from(targetSet).map(n => ({ note: n, mode: 'all' }));
  } else if (type === 'convert_hold') {
    selectedInfoList.forEach(s => { if (s.note.type === 'tap') s.note.type = 'hold'; });
  } else if (type === 'convert_tap') {
    selectedInfoList.forEach(s => { if (s.note.type === 'hold') s.note.type = 'tap'; });
  } else if (type === 'toggle_mid_judge') {
    // 判定なしの中間は、判定・音・ノーツ数がなく、ゲームでは表示しない
    selectedInfoList.forEach(s => {
      if (s.mode !== 'part' || s.part !== 'mid' || !s.note.intermediates) return;
      const mid = s.note.intermediates.find(m => m.id === s.midId);
      if (!mid) return;
      if (mid.noJudge) delete mid.noJudge;
      else mid.noJudge = true;
    });
  } else if (type === 'selectAll') {
    const newSelected = [];
    selectedInfoList.forEach(s => {
      if (s.note.type === 'slide') {
        const root = getRootNote(s.note);
        getTreeNotes(root).forEach(note => {
          if (!newSelected.some(selected => selected.note === note)) {
            newSelected.push({ note, mode: 'all' });
          }
        });
      } else {
        newSelected.push(s);
      }
    });
    selectedInfoList = newSelected;
  } else if (type === 'selectAllNotes') {
    selectedInfoList = notes.map(n => ({ note: n, mode: 'all' }));
  }
  draw();
}
