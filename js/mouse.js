// マウスとキーボードでの編集

// ===== マウス =====
// クリックで選択・ドラッグ開始。ツールを選んでいれば置く。空いた所では範囲選択
canvas.addEventListener('mousedown', (e) => {
  if (isPlaying || e.button !== 0) return;
  document.activeElement.blur(); // 入力中の BPM などを先に確定し、取り消しの順番を守る

  const { lane, tick, mouseX, mouseY } = getGridPos(e);
  const width = 4;
  const hit = hitTest(mouseX, mouseY);

  if (hit) {
    const isAlreadyAll = selectedInfoList.some(s => s.note === hit.note && s.mode === 'all');
    const targetMode = (e.ctrlKey || isAlreadyAll || hit.mode === 'all') ? 'all' : 'part';

    if (targetMode === 'all' && hit.note.type === 'slide') {
      const root = getRootNote(hit.note);
      const tree = getTreeNotes(root);
      if (e.ctrlKey) {
        const hasAny = tree.some(note => selectedInfoList.some(s => s.note === note));
        if (hasAny) {
          selectedInfoList = selectedInfoList.filter(s => !tree.includes(s.note));
        } else {
          tree.forEach(note => selectedInfoList.push({ note, mode: 'all' }));
        }
      } else {
        selectedInfoList = tree.map(note => ({ note, mode: 'all' }));
      }
    } else {
      const newItem = { note: hit.note, mode: targetMode, part: hit.part, midId: hit.midId };
      if (e.ctrlKey) {
        const idx = selectedInfoList.findIndex(s => s.note === hit.note);
        if (idx >= 0) selectedInfoList.splice(idx, 1);
        else selectedInfoList.push(newItem);
        normalizeSelections();
      } else {
        selectedInfoList = [newItem];
      }
    }

    saveState();

    dragTarget = {
      primaryHit: hit,
      handle: hit.handle,
      startLane: lane,
      startTick: tick,
      items: selectedInfoList.map(item => {
        const n = item.note;
        const initStartT = n.startTick !== undefined ? n.startTick : n.tick;
        const initEndT = n.endTick !== undefined ? n.endTick : n.tick;
        const initStartL = n.startLane !== undefined ? n.startLane : n.lane;
        const initEndL = n.endLane !== undefined ? n.endLane : n.lane;

        let initT = initStartT;
        let initL = initStartL;
        let initW = n.width !== undefined ? n.width : n.startWidth;

        if (item.part === 'mid' && item.midId !== undefined && n.intermediates) {
          const mid = n.intermediates.find(m => m.id === item.midId);
          if (mid) {
            initT = mid.tick;
            initL = mid.lane;
            initW = mid.width;
          }
        }

        return {
          note: n,
          mode: item.mode,
          part: item.part,
          midId: item.midId,
          initLane: initL,
          initTick: initT,
          initStartTick: initStartT,
          initEndTick: initEndT,
          initStartLane: initStartL,
          initEndLane: initEndL,
          initStartWidth: n.startWidth !== undefined ? n.startWidth : n.width,
          initEndWidth: n.endWidth !== undefined ? n.endWidth : n.width,
          initWidth: initW,
          initIntermediates: n.intermediates ? n.intermediates.map(m => ({ id: m.id, lane: m.lane, width: m.width, tick: m.tick })) : []
        };
      })
    };
  } else if (currentTool) {
    saveState();
    const split = parseInt(document.getElementById('splitSelect').value);
    const minSpan = (BASE_TICKS / split);

    if (currentTool === 'mid' || currentTool === 'mid_nojudge') {
      const targetSlide = findSlideForMid(lane, tick);
      if (targetSlide) {
        const invalidTicks = [targetSlide.startTick, targetSlide.endTick, ...(targetSlide.intermediates || []).map(m => m.tick)];
        if (!invalidTicks.includes(tick)) {
          if (!targetSlide.intermediates) targetSlide.intermediates = [];
          if (!targetSlide.sectionCurves) targetSlide.sectionCurves = [];

          const currentNodes = [
            { tick: targetSlide.startTick },
            ...targetSlide.intermediates,
            { tick: targetSlide.endTick }
          ].sort((a, b) => a.tick - b.tick);
          const currentSectionCount = currentNodes.length - 1;
          while (targetSlide.sectionCurves.length < currentSectionCount) {
            targetSlide.sectionCurves.push('linear');
          }
          targetSlide.sectionCurves.length = currentSectionCount;

          let insertSectionIdx = 0;
          for (let i = 0; i < currentNodes.length - 1; i++) {
            if (tick > currentNodes[i].tick && tick < currentNodes[i + 1].tick) {
              insertSectionIdx = i;
              break;
            }
          }
          const currentCurve = targetSlide.sectionCurves[insertSectionIdx] || 'linear';
          targetSlide.sectionCurves.splice(insertSectionIdx, 0, currentCurve);

          const newMid = { id: Date.now() + Math.random(), lane, width, tick };
          if (currentTool === 'mid_nojudge') newMid.noJudge = true; // 判定・音・ノーツ数なしの中間
          targetSlide.intermediates.push(newMid);
          targetSlide.intermediates.sort((a, b) => a.tick - b.tick);
          selectedInfoList = [{ note: targetSlide, mode: 'part', part: 'mid', midId: newMid.id }];
          draw();
        } else {
          selectedInfoList = [];
        }
      } else {
        selectedInfoList = [];
      }
    } else if (currentTool === 'bpm') {
      const newNote = { id: Date.now() + Math.random(), type: 'bpm', tick, bpm: getBpmAtTick(tick) };
      notes.push(newNote);
      invalidateBpmCache();
      selectedInfoList = [{ note: newNote, mode: 'part', part: 'start' }];
      draw();
    } else if (currentTool === 'signature') {
      const newNote = createSignatureNote(tick);
      notes.push(newNote);
      selectedInfoList = [{ note: newNote, mode: 'part', part: 'start' }];
      draw();
    } else {
      let newNote;
      const clampedL = Math.max(0, Math.min(TOTAL_LANES - width, lane));
      if (currentTool === 'tap' || currentTool === 'hold') {
        newNote = { id: Date.now() + Math.random(), type: currentTool, lane: clampedL, width, tick };
      } else if (currentTool === 'slide') {
        newNote = {
          id: Date.now() + Math.random(), type: 'slide',
          startLane: clampedL, startWidth: width, startTick: tick,
          endLane: clampedL, endWidth: width, endTick: tick + minSpan,
          intermediates: [], sectionCurves: ['linear']
        };
      }
      if (newNote) {
        notes.push(newNote);
        selectedInfoList = [{ note: newNote, mode: 'part', part: 'start' }];
      }
    }
  } else {
    if (!e.ctrlKey) selectedInfoList = [];
    selectionBox = {
      active: true,
      startX: mouseX,
      startY: mouseY,
      currentX: mouseX,
      currentY: mouseY
    };
  }
  draw();
});

canvas.addEventListener('mousemove', (e) => {
  const { lane, tick, mouseX, mouseY } = getGridPos(e);

  if (selectionBox.active) {
    selectionBox.currentX = mouseX;
    selectionBox.currentY = mouseY;
    draw();
    return;
  }

  if (!dragTarget || isPlaying) return;

  // 上下の端までドラッグしたらスクロールする
  if (mouseY < HEADER_HEIGHT + 20) {
    scrollY = clampScrollY(scrollY + 10);
  } else if (mouseY > canvas.height - 20) {
    scrollY = clampScrollY(scrollY - 10);
  }

  const handle = dragTarget.handle;
  const deltaTick = tick - dragTarget.startTick;
  const deltaLane = lane - dragTarget.startLane;
  const split = parseInt(document.getElementById('splitSelect').value);
  const minSpan = (BASE_TICKS / split);

  if (handle === 'move') {
    let groupMinL = Infinity, groupMaxR = -Infinity, groupMinT = Infinity;

    dragTarget.items.forEach(item => {
      const n = item.note;
      if (n.type === 'slide') {
        groupMinL = Math.min(groupMinL, item.initStartLane, item.initEndLane);
        groupMaxR = Math.max(groupMaxR, item.initStartLane + item.initStartWidth, item.initEndLane + item.initEndWidth);
        groupMinT = Math.min(groupMinT, item.initStartTick, item.initEndTick);
        if (item.initIntermediates) {
          item.initIntermediates.forEach(m => {
            groupMinL = Math.min(groupMinL, m.lane);
            groupMaxR = Math.max(groupMaxR, m.lane + m.width);
            groupMinT = Math.min(groupMinT, m.tick);
          });
        }
      } else if (isLineNote(n)) {
        groupMinT = Math.min(groupMinT, item.initTick);
      } else {
        groupMinL = Math.min(groupMinL, item.initLane);
        groupMaxR = Math.max(groupMaxR, item.initLane + item.initWidth);
        groupMinT = Math.min(groupMinT, item.initTick);
      }
    });

    const clampedDeltaLane = isFinite(groupMinL) ? Math.max(-groupMinL, Math.min(TOTAL_LANES - groupMaxR, deltaLane)) : 0;
    const clampedDeltaTick = Math.max(-groupMinT, deltaTick);

    dragTarget.items.forEach(item => {
      const n = item.note;

      if (n.type === 'tap' || n.type === 'hold') {
        n.lane = item.initLane + clampedDeltaLane;
        n.tick = item.initTick + clampedDeltaTick;
      } else if (isLineNote(n)) {
        n.tick = Math.max(0, item.initTick + clampedDeltaTick);
        invalidateBpmCache();
      } else if (n.type === 'slide') {
        if (item.mode === 'all') {
          n.startTick = item.initStartTick + clampedDeltaTick;
          n.endTick = item.initEndTick + clampedDeltaTick;
          n.startLane = item.initStartLane + clampedDeltaLane;
          n.endLane = item.initEndLane + clampedDeltaLane;

          if (n.intermediates && item.initIntermediates) {
            n.intermediates.forEach(m => {
              const initM = item.initIntermediates.find(x => x.id === m.id);
              if (initM) {
                m.tick = initM.tick + clampedDeltaTick;
                m.lane = initM.lane + clampedDeltaLane;
              }
            });
          }
        } else if (item.part === 'start') {
          n.startLane = Math.max(0, Math.min(TOTAL_LANES - n.startWidth, item.initStartLane + deltaLane));
          let nextLimitTick = (n.intermediates && n.intermediates.length > 0) ? n.intermediates[0].tick : n.endTick;
          // 始点から伸びる分岐の次の点も越えない
          notes.filter(cb => cb.parentId === n.id && cb.parentMidId === 'start').forEach(cb => {
            nextLimitTick = Math.min(nextLimitTick, (cb.intermediates && cb.intermediates.length > 0) ? Math.min(...cb.intermediates.map(m => m.tick)) : cb.endTick);
          });
          n.startTick = Math.min(nextLimitTick - minSpan, Math.max(0, item.initStartTick + deltaTick));
        } else if (item.part === 'end') {
          n.endLane = Math.max(0, Math.min(TOTAL_LANES - n.endWidth, item.initEndLane + deltaLane));
          let prevLimitTick = (n.intermediates && n.intermediates.length > 0) ? n.intermediates[n.intermediates.length - 1].tick : n.startTick;
          // 終点へ合流する分岐の前の点も越えない
          notes.filter(cb => cb.parentId === n.id && cb.parentMidId === 'end').forEach(cb => {
            prevLimitTick = Math.max(prevLimitTick, (cb.intermediates && cb.intermediates.length > 0) ? Math.max(...cb.intermediates.map(m => m.tick)) : cb.startTick);
          });
          n.endTick = Math.max(prevLimitTick + minSpan, item.initEndTick + deltaTick);
        } else if (item.part === 'mid' && item.midId) {
          const mid = n.intermediates.find(m => m.id === item.midId);
          if (mid) {
            mid.lane = Math.max(0, Math.min(TOTAL_LANES - mid.width, item.initLane + deltaLane));

            const currentSorted = [...n.intermediates].sort((a, b) => a.tick - b.tick);
            const myIdx = currentSorted.indexOf(mid);
            const prevT = myIdx > 0 ? currentSorted[myIdx - 1].tick : n.startTick;
            const nextT = myIdx < currentSorted.length - 1 ? currentSorted[myIdx + 1].tick : n.endTick;

            let minAllowedT = prevT + minSpan;
            let maxAllowedT = nextT - minSpan;
            const childBranches = notes.filter(cb => cb.parentId === n.id && cb.parentMidId === item.midId);
            childBranches.forEach(cb => {
              if (cb.branchType === 'end') {
                maxAllowedT = Math.min(maxAllowedT, cb.endTick - minSpan);
              } else if (cb.branchType === 'start') {
                minAllowedT = Math.max(minAllowedT, cb.startTick + minSpan);
              }
            });

            const targetT = Math.max(minAllowedT, Math.min(maxAllowedT, item.initTick + deltaTick));
            mid.tick = targetT;
          }
        }
      }
    });
  } else if (handle === 'left' || handle === 'right') {
    dragTarget.items.forEach(item => {
      const n = item.note;
      if (item.mode === 'part') {
        if (n.type === 'slide') {
          if (item.part === 'start') {
            if (handle === 'right') n.startWidth = Math.max(1, Math.min(TOTAL_LANES - n.startLane, item.initStartWidth + deltaLane));
            else if (handle === 'left') {
              n.startLane = Math.max(0, Math.min(item.initStartLane + item.initStartWidth - 1, item.initStartLane + deltaLane));
              n.startWidth = Math.max(1, item.initStartWidth - deltaLane);
            }
          } else if (item.part === 'end') {
            if (handle === 'right') n.endWidth = Math.max(1, Math.min(TOTAL_LANES - n.endLane, item.initEndWidth + deltaLane));
            else if (handle === 'left') {
              n.endLane = Math.max(0, Math.min(item.initEndLane + item.initEndWidth - 1, item.initEndLane + deltaLane));
              n.endWidth = Math.max(1, item.initEndWidth - deltaLane);
            }
          } else if (item.part === 'mid' && item.midId) {
            const mid = n.intermediates.find(m => m.id === item.midId);
            if (mid) {
              if (handle === 'right') mid.width = Math.max(1, Math.min(TOTAL_LANES - mid.lane, item.initWidth + deltaLane));
              else if (handle === 'left') {
                mid.lane = Math.max(0, Math.min(item.initLane + item.initWidth - 1, item.initLane + deltaLane));
                mid.width = Math.max(1, item.initWidth - deltaLane);
              }
            }
          }
        } else if (n.type === 'tap' || n.type === 'hold') {
          if (handle === 'right') n.width = Math.max(1, Math.min(TOTAL_LANES - n.lane, item.initWidth + deltaLane));
          else if (handle === 'left') {
            n.lane = Math.max(0, Math.min(item.initLane + item.initWidth - 1, item.initLane + deltaLane));
            n.width = Math.max(1, item.initWidth - deltaLane);
          }
        }
      } else if (item.mode === 'all') {
        if (handle === 'right') {
          if (n.type === 'slide') {
            n.startWidth = Math.max(1, Math.min(TOTAL_LANES - n.startLane, item.initStartWidth + deltaLane));
            n.endWidth = Math.max(1, Math.min(TOTAL_LANES - n.endLane, item.initEndWidth + deltaLane));
            if (n.intermediates && item.initIntermediates) {
              n.intermediates.forEach(m => {
                const initM = item.initIntermediates.find(x => x.id === m.id);
                if (initM) {
                  m.width = Math.max(1, Math.min(TOTAL_LANES - m.lane, initM.width + deltaLane));
                }
              });
            }
          }
        } else if (handle === 'left') {
          if (n.type === 'slide') {
            n.startLane = Math.max(0, Math.min(item.initStartLane + item.initStartWidth - 1, item.initStartLane + deltaLane));
            n.startWidth = Math.max(1, item.initStartWidth - deltaLane);
            n.endLane = Math.max(0, Math.min(item.initEndLane + item.initEndWidth - 1, item.initEndLane + deltaLane));
            n.endWidth = Math.max(1, item.initEndWidth - deltaLane);
            if (n.intermediates && item.initIntermediates) {
              n.intermediates.forEach(m => {
                const initM = item.initIntermediates.find(x => x.id === m.id);
                if (initM) {
                  m.lane = Math.max(0, Math.min(initM.lane + initM.width - 1, initM.lane + deltaLane));
                  m.width = Math.max(1, initM.width - deltaLane);
                }
              });
            }
          }
        }
      }
    });
  }

  draw();
});

window.addEventListener('mouseup', (e) => {
  // 左サイドバーの上で離したら消す。ドラッグ開始時の記録で 1 回の取り消しで戻る
  if (dragTarget && !isPlaying && isOverTrash(e)) {
    trashDraggedNotes();
    dragTarget = null;
    commitPendingUndo();
    return;
  }
  endTrashDrag();

  if (selectionBox.active) {
    const rx = Math.min(selectionBox.startX, selectionBox.currentX);
    const ry = Math.min(selectionBox.startY, selectionBox.currentY);
    const rw = Math.abs(selectionBox.currentX - selectionBox.startX);
    const rh = Math.abs(selectionBox.currentY - selectionBox.startY);

    const laneAreaWidth = canvas.width - (LANE_OFFSET_X * 2);
    const laneWidth = laneAreaWidth / TOTAL_LANES;
    const effHeight = getEffectiveBarHeight();

    const selRect = { x: rx, y: ry, w: rw, h: rh };

    function rectsIntersect(r1, r2) {
      return !(r2.x > r1.x + r1.w ||
               r2.x + r2.w < r1.x ||
               r2.y > r1.y + r1.h ||
               r2.y + r2.h < r1.y);
    }

    notes.forEach(n => {
      let partBarRects = [];

      if (n.type === 'tap' || n.type === 'hold') {
        const x = LANE_OFFSET_X + n.lane * laneWidth;
        const w = n.width * laneWidth;
        const y = canvas.height - ((n.tick / BASE_TICKS) * effHeight - scrollY);
        partBarRects.push({ x, y: y - 5, w, h: 10 });
      } else if (isLineNote(n)) {
        const y = canvas.height - ((n.tick / BASE_TICKS) * effHeight - scrollY);
        partBarRects.push({ x: LANE_OFFSET_X, y: y - 4, w: laneAreaWidth, h: 8 });
      } else if (n.type === 'slide') {
        const sy = canvas.height - ((n.startTick / BASE_TICKS) * effHeight - scrollY);
        const sx = LANE_OFFSET_X + n.startLane * laneWidth;
        const sw = n.startWidth * laneWidth;
        partBarRects.push({ x: sx, y: sy - 6, w: sw, h: 12 });

        if (n.intermediates) {
          n.intermediates.forEach(m => {
            const my = canvas.height - ((m.tick / BASE_TICKS) * effHeight - scrollY);
            const mx = LANE_OFFSET_X + m.lane * laneWidth;
            const mw = m.width * laneWidth;
            partBarRects.push({ x: mx, y: my - 3, w: mw, h: 6 });
          });
        }

        const ey = canvas.height - ((n.endTick / BASE_TICKS) * effHeight - scrollY);
        const ex = LANE_OFFSET_X + n.endLane * laneWidth;
        const ew = n.endWidth * laneWidth;
        partBarRects.push({ x: ex, y: ey - 6, w: ew, h: 12 });
      }

      const isHit = partBarRects.some(r => rectsIntersect(selRect, r));

      if (isHit) {
        const targetMode = (n.type === 'slide') ? 'all' : 'part';
        if (!selectedInfoList.some(s => s.note === n)) {
          selectedInfoList.push({ note: n, mode: targetMode });
        }
      }
    });

    selectionBox.active = false;
    draw();
  }

  notes.forEach(n => {
    if (n.type === 'slide' && n.intermediates) {
      n.intermediates.sort((a, b) => a.tick - b.tick);
    }
  });

  dragTarget = null;
  commitPendingUndo();
});

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (isPlaying) return;
  if (e.ctrlKey) {
    changeZoom(e.deltaY * -0.001);
  } else {
    scrollY = clampScrollY(scrollY - e.deltaY);
    draw();
  }
});

// ===== キーボード =====
window.addEventListener('keydown', (e) => {
  // 入力欄・モーダル・プレビューなどの最中は止める。判定は shortcuts.js の isEditorKeyBlocked
  if (isEditorKeyBlocked()) return;

  if (e.code === 'Space' && e.shiftKey) { // Shift+Space: 再生中でも最初から再生し直す
    e.preventDefault();
    if (isPlaying) stopPlay();
    playFromStart();
    return;
  }

  if (e.code === 'Space') {
    e.preventDefault();
    if (isPlaying) {
      stopPlay();
    } else {
      playFromCurrent();
    }
    return;
  }

  if (isPlaying) return;

  if (e.ctrlKey || e.metaKey) {
    if (e.key === 'z' || e.key === 'Z') {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    } else if (e.key === 'y' || e.key === 'Y') {
      e.preventDefault();
      redo();
    } else if (e.key === '+' || e.key === '=' || e.key === ';') {
      e.preventDefault();
      changeZoom(0.2);
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      changeZoom(-0.2);
    } else if (e.key === 'c' || e.key === 'C') {
      e.preventDefault();
      if (selectedInfoList.some(s => s.mode === 'all' || s.note.type === 'tap' || s.note.type === 'hold' || isLineNote(s.note))) {
        clipboardNotes = selectedInfoList.map(s => JSON.parse(JSON.stringify(s.note)));
      }
    } else if (e.key === 'x' || e.key === 'X') {
      e.preventDefault();
      saveState();
      if (selectedInfoList.some(s => s.mode === 'all' || s.note.type === 'tap' || s.note.type === 'hold' || isLineNote(s.note))) {
        clipboardNotes = selectedInfoList.map(s => JSON.parse(JSON.stringify(s.note)));
        notes = notes.filter(n => !selectedInfoList.some(s => s.note === n));
        invalidateBpmCache();
        selectedInfoList = [];
        draw();
      }
    } else if (e.key === 'v' || e.key === 'V') {
      e.preventDefault();
      pasteNotes();
    } else if (e.key === 'a' || e.key === 'A') {
      e.preventDefault();
      selectedInfoList = notes.map(n => ({ note: n, mode: 'all' }));
      draw();
    } else if (e.code === 'KeyS') {
      e.preventDefault(); // ブラウザの「名前を付けて保存」を出さない
      if (e.shiftKey) exportData(); // Ctrl+Shift+S で書き出し
      else saveTempData();
    } else if (e.code === 'KeyO') {
      e.preventDefault(); // 旧ショートカット。一覧には出さず、互換のために残す
      exportData();
    }
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    if (selectedInfoList.length > 0) {
      deleteSelectedNotes();
      draw();
    }
  }
});
