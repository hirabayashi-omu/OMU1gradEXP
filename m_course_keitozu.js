/**
 * Mコース（エネルギー機械コース）科目系統図 & シラバスビューア
 * クラス成績管理システム (kosen_grade_manager.html) の科目系統図・シラバス機能を継承し、
 * ボタン中心のやわらかいデザインUIとして実装。
 */
window.MCourseKeitozu = (function () {
    const FIELD_OPTIONS = [
        {
            id: '物質プロセス',
            group: '生活基盤分野',
            label: '物質プロセス領域',
            icon: '🧪',
            desc: '化学工学・食品・バイオ・コスメ・高純度化など物質変換プロセスを学ぶ',
            baseSubject: '生活と物質',
            g4Subject: '物質プロセス基礎',
            g5Subjects: ['食品エンジニアリング', 'コスメティックス', 'バイオテクノロジー', '高純度化技術']
        },
        {
            id: '物質デザイン',
            group: '生活基盤分野',
            label: '物質デザイン領域',
            icon: '🔬',
            desc: '環境モニタリング・エネルギー変換・センサ・機能性材料を学ぶ',
            baseSubject: '生活と物質',
            g4Subject: '物質デザイン概論',
            g5Subjects: ['環境モニタリング', 'エネルギー変換デバイス', '食と健康のセンサ', '環境対応デバイス']
        },
        {
            id: '環境インフラ',
            group: '社会基盤分野',
            label: '環境インフラ領域',
            icon: '🏗️',
            desc: '防災工学・社会基盤構造・環境衛生・水環境・インフラ維持管理を学ぶ',
            baseSubject: '社会と環境',
            g4Subject: '防災工学',
            g5Subjects: ['社会基盤構造', '環境衛生工学', '維持管理工学', '水環境工学']
        },
        {
            id: '環境デザイン',
            group: '社会基盤分野',
            label: '環境デザイン領域',
            icon: '🌿',
            desc: 'エルゴノミクス・環境デザイン・インクルーシブ・空間情報・環境行動を学ぶ',
            baseSubject: '社会と環境',
            g4Subject: 'エルゴノミクス',
            g5Subjects: ['環境デザイン論', 'インクルーシブデザイン', '空間情報学', '環境行動']
        }
    ];

    const ART_OPTIONS = ['美術', '音楽', '書道'];
    const BOUSAI_OPTIONS = [
        { value: 'none', label: '未履修' },
        { value: '1', label: '1年' },
        { value: '2', label: '2年' },
        { value: '3', label: '3年' },
        { value: '4', label: '4年' }
    ];
    const LANG4_OPTIONS = ['英語A', '英語B', '中国語', 'ドイツ語'];
    const JINBUN5_OPTIONS = ['法律', '経済', '哲学', '心理学'];
    const PROF_OPT_SUBJECTS = [
        'システム安全入門',
        '環境システム工学',
        '資源と産業',
        '環境倫理'
    ];

    const state = {
        selectedField: '物質プロセス', // デフォルト選択
        selectedArt: '美術',
        bousaiGrade: 'none',
        selectedLang4: '英語A',
        selectedJinbun5: '法律',
        hasGendaiButsuri: true,
        profOpts: ['システム安全入門', '環境システム工学', '資源と産業', '環境倫理'],
        controlsOpen: false, // 通常時は隠す
        zoom: 1.0,
        initialized: false
    };

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function getFieldMeta(fieldId) {
        return FIELD_OPTIONS.find(f => f.id === fieldId) || FIELD_OPTIONS[0];
    }

    function findCurriculumSubject(name, grade) {
        const list = window.M_CURRICULUM_DATA || [];
        if (grade !== undefined && grade !== null) {
            const exact = list.find(s => s.name === name && s.target_grade === grade);
            if (exact) return exact;
        }
        return list.find(s => s.name === name) || null;
    }

    function findTreeNode(nodeName, lookupName) {
        const trees = window.M_KEITOZU_TREE_NODES || [];
        return trees.find(t => t.name === nodeName || t.name === lookupName) || null;
    }

    function setField(fieldId) {
        state.selectedField = fieldId;
        renderAll();
    }

    function setArt(art) {
        state.selectedArt = art;
        renderAll();
    }

    function setBousaiGrade(g) {
        state.bousaiGrade = g;
        renderAll();
    }

    function setLang4(lang) {
        state.selectedLang4 = lang;
        renderAll();
    }

    function setJinbun5(subj) {
        state.selectedJinbun5 = subj;
        renderAll();
    }

    function toggleGendaiButsuri() {
        state.hasGendaiButsuri = !state.hasGendaiButsuri;
        renderAll();
    }

    function toggleProfOpt(subjName) {
        const idx = state.profOpts.indexOf(subjName);
        if (idx >= 0) {
            state.profOpts.splice(idx, 1);
        } else {
            state.profOpts.push(subjName);
        }
        renderAll();
    }

    function toggleControls() {
        state.controlsOpen = !state.controlsOpen;
        renderControls();
    }

    function getBaseSvgWidth(viewport) {
        if (!viewport) return 960;
        const vw = viewport.clientWidth || window.innerWidth || 960;
        // PCでは画面領域に合わせて連動拡大、スマホでは文字が読める最小基準幅(820px)を確保
        return vw >= 780 ? Math.max(760, vw - 24) : 820;
    }

    function getBaseSvgWidth(viewport) {
        if (!viewport) return 960;
        const vw = viewport.clientWidth || window.innerWidth || 960;
        // PCでは画面領域に合わせて連動拡大、スマホでは文字が読める最小基準幅(820px)を確保
        return vw >= 780 ? Math.max(760, vw - 24) : 820;
    }

    function zoomSvg(factor) {
        const viewport = document.getElementById('m-keitozu-svg-viewport');
        const oldZoom = state.zoom;
        const newZoom = Math.max(0.4, Math.min(2.6, oldZoom * factor));
        if (viewport && newZoom !== oldZoom) {
            const cx = viewport.scrollLeft + viewport.clientWidth / 2;
            const cy = viewport.scrollTop + viewport.clientHeight / 2;
            const ratio = newZoom / oldZoom;
            state.zoom = newZoom;
            applyZoom();
            viewport.scrollLeft = Math.max(0, cx * ratio - viewport.clientWidth / 2);
            viewport.scrollTop = Math.max(0, cy * ratio - viewport.clientHeight / 2);
        } else {
            state.zoom = newZoom;
            applyZoom();
        }
    }

    function resetZoom() {
        state.zoom = 1.0;
        applyZoom();
        const viewport = document.getElementById('m-keitozu-svg-viewport');
        if (viewport) {
            viewport.scrollLeft = 0;
            viewport.scrollTop = 0;
        }
    }

    function fitToScreen() {
        const viewport = document.getElementById('m-keitozu-svg-viewport');
        if (!viewport) return;
        const base = getBaseSvgWidth(viewport);
        const target = Math.max(300, viewport.clientWidth - 20);
        state.zoom = Math.max(0.35, Math.min(1.5, target / base));
        applyZoom();
        viewport.scrollLeft = 0;
        viewport.scrollTop = 0;
    }

    function applyZoom() {
        const viewport = document.getElementById('m-keitozu-svg-viewport');
        const svg = viewport ? viewport.querySelector('.keitozu-exact-svg-canvas') : null;
        if (svg) {
            const base = getBaseSvgWidth(viewport);
            svg.style.width = `${Math.round(base * state.zoom)}px`;
            svg.style.maxWidth = 'none';
            svg.style.height = 'auto';
            svg.style.transform = '';
        }
        const label = document.getElementById('m-keitozu-zoom-label');
        if (label) {
            label.textContent = `${Math.round(state.zoom * 100)}%`;
        }
    }

    function renderControls() {
        const root = document.getElementById('m-course-controls');
        if (!root) return;

        const fieldMeta = getFieldMeta(state.selectedField);

        const fieldBtnsHtml = FIELD_OPTIONS.map(f => {
            const active = state.selectedField === f.id;
            return `
                <button type="button"
                    class="m-field-btn ${active ? 'is-active' : ''}"
                    onclick="MCourseKeitozu.setField('${f.id}')">
                    <span class="m-field-btn-top">
                        <span class="m-field-icon">${f.icon}</span>
                        <span class="m-field-group-badge">${f.group}</span>
                    </span>
                    <span class="m-field-name">${f.label}</span>
                    <span class="m-field-desc">${f.desc}</span>
                </button>
            `;
        }).join('');

        const artBtnsHtml = ART_OPTIONS.map(a => `
            <button type="button"
                class="m-pill-btn ${state.selectedArt === a ? 'is-active' : ''}"
                onclick="MCourseKeitozu.setArt('${a}')">${a}</button>
        `).join('');

        const bousaiBtnsHtml = BOUSAI_OPTIONS.map(b => `
            <button type="button"
                class="m-pill-btn ${state.bousaiGrade === b.value ? 'is-active' : ''}"
                onclick="MCourseKeitozu.setBousaiGrade('${b.value}')">${b.label}</button>
        `).join('');

        const lang4BtnsHtml = LANG4_OPTIONS.map(l => `
            <button type="button"
                class="m-pill-btn ${state.selectedLang4 === l ? 'is-active' : ''}"
                onclick="MCourseKeitozu.setLang4('${l}')">${l}</button>
        `).join('');

        const jinbun5BtnsHtml = JINBUN5_OPTIONS.map(j => `
            <button type="button"
                class="m-pill-btn ${state.selectedJinbun5 === j ? 'is-active' : ''}"
                onclick="MCourseKeitozu.setJinbun5('${j}')">${j}</button>
        `).join('');

        const profBtnsHtml = PROF_OPT_SUBJECTS.map(p => {
            const active = state.profOpts.includes(p);
            return `
                <button type="button"
                    class="m-pill-btn m-pill-toggle ${active ? 'is-active' : ''}"
                    onclick="MCourseKeitozu.toggleProfOpt('${p}')">
                    <span>${active ? '✓' : '＋'}</span> ${p}
                </button>
            `;
        }).join('');

        root.innerHTML = `
            <div class="m-control-panel ${state.controlsOpen ? 'is-open' : 'is-collapsed'}">
                <div class="m-control-summary-bar" onclick="MCourseKeitozu.toggleControls()">
                    <div class="m-summary-left">
                        <span class="m-summary-badge">${fieldMeta.icon} ${fieldMeta.group} / ${fieldMeta.label}</span>
                        <span class="m-summary-sub">選択科目: ${state.selectedArt}・${state.selectedLang4}・${state.selectedJinbun5}${state.hasGendaiButsuri ? '・現代物理学概論' : ''}</span>
                    </div>
                    <button type="button" class="m-pill-btn m-pill-sm ${state.controlsOpen ? 'is-active' : ''}" onclick="event.stopPropagation(); MCourseKeitozu.toggleControls()">
                        <span>${state.controlsOpen ? '▲ 設定を閉じる' : '⚙️ 分野・選択科目を変更'}</span>
                    </button>
                </div>

                ${state.controlsOpen ? `
                <div class="m-control-body">
                    <div class="m-control-divider"></div>
                    <div class="m-control-section">
                        <div class="m-control-title-row">
                            <div class="m-control-title">
                                <span class="m-step-pill">STEP 1</span>
                                応用専門分野（領域キャリア系列・4〜5年次）
                            </div>
                            <span class="m-control-hint">選択中: <strong>${fieldMeta.group} / ${fieldMeta.label}</strong></span>
                        </div>
                        <div class="m-field-grid">
                            ${fieldBtnsHtml}
                        </div>
                    </div>

                    <div class="m-control-divider"></div>

                    <div class="m-control-section">
                        <div class="m-control-title-row">
                            <div class="m-control-title">
                                <span class="m-step-pill">STEP 2</span>
                                その他の選択科目（ボタンで履修パターンを切り替え）
                            </div>
                        </div>
                        <div class="m-electives-grid">
                            <div class="m-elective-card">
                                <div class="m-elective-label">🎨 選択芸術 <span class="m-grade-chip">1年</span></div>
                                <div class="m-btn-group">${artBtnsHtml}</div>
                            </div>

                            <div class="m-elective-card">
                                <div class="m-elective-label">🛟 防災リテラシー <span class="m-sdgs-chip">🌱 SDGs</span></div>
                                <div class="m-btn-group">${bousaiBtnsHtml}</div>
                            </div>

                            <div class="m-elective-card">
                                <div class="m-elective-label">🌐 外国語選択 <span class="m-grade-chip">4年</span></div>
                                <div class="m-btn-group">${lang4BtnsHtml}</div>
                            </div>

                            <div class="m-elective-card">
                                <div class="m-elective-label">⚖️ 人文社会科学系選択 <span class="m-grade-chip">5年</span></div>
                                <div class="m-btn-group">${jinbun5BtnsHtml}</div>
                            </div>

                            <div class="m-elective-card">
                                <div class="m-elective-label">⚛️ 理数系選択 <span class="m-grade-chip">5年</span></div>
                                <div class="m-btn-group">
                                    <button type="button"
                                        class="m-pill-btn m-pill-toggle ${state.hasGendaiButsuri ? 'is-active' : ''}"
                                        onclick="MCourseKeitozu.toggleGendaiButsuri()">
                                        <span>${state.hasGendaiButsuri ? '✓' : '＋'}</span> 現代物理学概論
                                    </button>
                                </div>
                            </div>

                            <div class="m-elective-card m-elective-wide">
                                <div class="m-elective-label">🌱 専門共通選択科目 <span class="m-grade-chip">5年</span> <span class="m-sdgs-chip">SDGs</span></div>
                                <div class="m-btn-group">${profBtnsHtml}</div>
                            </div>
                        </div>
                    </div>
                </div>
                ` : ''}
            </div>
        `;
    }

    function renderSvg() {
        const container = document.getElementById('m-keitozu-svg-container');
        if (!container) return;

        const cData = window.M_EXACT_ORIGINAL_KEITOZU;
        if (!cData || !cData.nodes) {
            container.innerHTML = '<p style="padding:20px; color:#b91c1c;">科目系統図データが見つかりません。</p>';
            return;
        }

        const fieldMeta = getFieldMeta(state.selectedField);
        const w = cData.width || 841.92;
        const h = cData.height || 595.32;

        let svgHtml = `
            <svg class="keitozu-exact-svg-canvas" viewBox="0 0 ${w} ${h}" style="width:100%; max-width:1180px; height:auto; display:inline-block; vertical-align:middle; transition:transform 0.15s ease;">
                <rect x="0" y="0" width="${w}" height="${h}" fill="#fffdf8" rx="6" />
                <g class="grade-boundary-lines">
        `;

        (cData.grade_lines || []).forEach(gl => {
            svgHtml += `<line x1="${gl}" y1="96" x2="${gl}" y2="565" stroke="#dce3ea" stroke-width="1" stroke-dasharray="3,3" />`;
        });

        svgHtml += `</g><g class="cp-group-dividers">`;
        (cData.lines || []).forEach(l => {
            const isLongHorizontal = Math.abs(l.y1 - l.y2) < 1 && Math.abs(l.x2 - l.x1) > 400;
            if (isLongHorizontal && l.y1 >= 98 && l.y1 < 510) {
                svgHtml += `<line x1="120" y1="${l.y1}" x2="806.76" y2="${l.y2}" stroke="#e7e0d3" stroke-width="0.9" stroke-dasharray="4,3" />`;
            }
        });

        svgHtml += `</g><g class="grade-header-labels">`;
        (cData.grade_headers || []).forEach(gh => {
            svgHtml += `
                <rect x="${gh.x - 32}" y="74" width="64" height="17" fill="#eef6eb" rx="4" stroke="#9ec995" stroke-width="1"/>
                <text x="${gh.x}" y="86" font-size="8.5" font-weight="bold" fill="#2d5727" text-anchor="middle">${escapeHtml(gh.text)}</text>
            `;
        });

        svgHtml += `</g><g class="cp-group-banners">`;
        (cData.cp_banners || []).forEach(cpb => {
            const boxH = cpb.y2 - cpb.y1;
            svgHtml += `
                <rect x="35.88" y="${cpb.y1}" width="80" height="${boxH}" fill="#f7f2e8" stroke="#c8b89f" stroke-width="1.1" rx="4" />
                <text x="75.88" y="${cpb.y1 + 13}" font-size="8" font-weight="bold" fill="#4f3e2d" text-anchor="middle">${escapeHtml(cpb.cp)}</text>
                <text x="75.88" y="${cpb.y1 + 25}" font-size="6.1" font-weight="bold" fill="#6b5642" text-anchor="middle">${escapeHtml(cpb.title.slice(0, 8))}</text>
                ${cpb.title.length > 8 ? `<text x="75.88" y="${cpb.y1 + 35}" font-size="5.7" font-weight="bold" fill="#7c6652" text-anchor="middle">${escapeHtml(cpb.title.slice(8, 17))}</text>` : ''}
            `;
        });

        svgHtml += `</g><g class="keitozu-original-vector-lines">`;
        (cData.lines || []).forEach((l, idx) => {
            const isLongHorizontal = Math.abs(l.y1 - l.y2) < 1 && Math.abs(l.x2 - l.x1) > 400;
            const isTinyNoise = Math.abs(l.x2 - l.x1) < 3 && Math.abs(l.y2 - l.y1) < 3;
            if (isLongHorizontal || isTinyNoise) return;
            svgHtml += `<line id="m-kline-${idx}" class="keitozu-vector-line" x1="${l.x1}" y1="${l.y1}" x2="${l.x2}" y2="${l.y2}" stroke="#8795a1" stroke-width="1.2" data-from="${escapeHtml(l.from || '')}" data-to="${escapeHtml(l.to || '')}" />`;
        });

        svgHtml += `</g><g class="keitozu-original-junction-dots">`;
        (cData.dots || []).forEach(dot => {
            svgHtml += `<circle cx="${dot.cx}" cy="${dot.cy}" r="2.2" fill="#64748b" />`;
        });

        svgHtml += `</g><g class="keitozu-original-vector-nodes">`;

        const allNodes = [];
        (cData.nodes || []).forEach(n => {
            if (n.name === '領域科目群' && n.grade === 5) {
                // 5年次の領域科目4つを略さず個別に縦並びで配置
                const g5List = fieldMeta.g5Subjects || [];
                g5List.forEach((subjTitle, idx) => {
                    const yPos = 509.4 + idx * 13.0;
                    allNodes.push({
                        name: subjTitle,
                        x: n.x,
                        y: yPos,
                        w: Math.max(n.w || 73.92, 84),
                        h: 10.4,
                        grade: 5,
                        isExpandedDomainG5: true,
                        origY: n.y
                    });
                    // 2番目〜4番目の枝線を追加
                    if (idx > 0) {
                        const branchY = yPos + 5.2;
                        svgHtml += `<line class="keitozu-vector-line" x1="688" y1="${branchY}" x2="${n.x}" y2="${branchY}" stroke="#8795a1" stroke-width="1.2" data-from="領域科目群" data-to="${escapeHtml(subjTitle)}" />`;
                    }
                });
                if (g5List.length > 1) {
                    const topY = 509.4 + 5.2;
                    const bottomY = 509.4 + (g5List.length - 1) * 13.0 + 5.2;
                    svgHtml += `<line class="keitozu-vector-line" x1="688" y1="${topY}" x2="688" y2="${bottomY}" stroke="#8795a1" stroke-width="1.2" data-from="領域科目群" data-to="領域科目群" />`;
                    svgHtml += `<circle cx="688" cy="${topY}" r="2.2" fill="#64748b" />`;
                }
            } else {
                allNodes.push(n);
            }
        });

        allNodes.forEach((n, nIdx) => {
            const subjName = n.name;
            let targetLookupName = subjName;
            let displayName = subjName;
            let nodeKind = 'regular'; // 'regular' | 'selected' | 'unselected' | 'specialty'
            let domainGroupFlag = ''; // 'g4' | 'g5'

            if (n.isExpandedDomainG5) {
                targetLookupName = subjName;
                displayName = subjName;
                nodeKind = 'selected';
                domainGroupFlag = 'g5';
            } else if (subjName === '芸術' || subjName === '選択芸術') {
                targetLookupName = state.selectedArt;
                displayName = `芸術(${targetLookupName})`;
                nodeKind = 'selected';
            } else if (['美術', '音楽', '書道'].includes(subjName)) {
                nodeKind = (subjName === state.selectedArt) ? 'selected' : 'unselected';
            } else if (subjName === '防災リテラシー') {
                if (state.bousaiGrade === 'none') {
                    nodeKind = 'unselected';
                    displayName = '防災リテラシー(未)';
                } else {
                    nodeKind = 'selected';
                    displayName = `防災(${state.bousaiGrade}年履修)`;
                }
            } else if (subjName === '周辺領域分野基礎科目' || subjName.includes('周辺領域')) {
                targetLookupName = fieldMeta.baseSubject;
                displayName = fieldMeta.baseSubject;
                nodeKind = 'selected';
            } else if (subjName === '領域科目群(4年)' || (subjName === '領域科目群' && n.grade === 4)) {
                targetLookupName = fieldMeta.g4Subject;
                displayName = fieldMeta.g4Subject;
                nodeKind = 'selected';
                domainGroupFlag = 'g4';
            } else if (subjName === '語学系選択科目' || subjName === '外国語選択') {
                targetLookupName = state.selectedLang4;
                displayName = `外国語(${targetLookupName})`;
                nodeKind = 'selected';
            } else if (subjName === '人文社会系選択科目' || subjName === '人文社会科学系選択') {
                targetLookupName = state.selectedJinbun5;
                displayName = `人文社会(${targetLookupName})`;
                nodeKind = 'selected';
            } else if (subjName === '現代物理学概論') {
                if (!state.hasGendaiButsuri) return;
                nodeKind = 'selected';
            } else if (PROF_OPT_SUBJECTS.includes(subjName)) {
                if (!state.profOpts.includes(subjName)) return;
                nodeKind = 'selected';
            } else {
                const found = findCurriculumSubject(targetLookupName, n.grade);
                if (found && (found.course === 'エネルギー機械コース' || (found.category && found.category.includes('専門')))) {
                    nodeKind = 'specialty';
                }
            }

            let fill = '#ffffff';
            let stroke = '#94a3b8';
            let textColor = '#334155';
            let strokeWidth = '1.1';
            let strokeDash = '';

            if (nodeKind === 'selected') {
                fill = '#e8f5e4';
                stroke = '#5a9f4d';
                textColor = '#1e461a';
                strokeWidth = '1.4';
            } else if (nodeKind === 'specialty') {
                fill = '#f0f7ff';
                stroke = '#60a5fa';
                textColor = '#1e3a8a';
                strokeWidth = '1.2';
            } else if (nodeKind === 'unselected') {
                fill = '#f8fafc';
                stroke = '#cbd5e1';
                textColor = '#94a3b8';
                strokeWidth = '1';
                strokeDash = 'stroke-dasharray="2.5,2"';
            }

            let fontSize = 6.7;
            if (displayName.length > 11) fontSize = 5.0;
            else if (displayName.length > 9) fontSize = 5.6;
            else if (displayName.length > 7) fontSize = 6.1;

            svgHtml += `
                <g id="m-vnode-${nIdx}" class="keitozu-vector-node"
                   data-name="${escapeHtml(subjName)}"
                   data-lookup="${escapeHtml(targetLookupName)}"
                   data-grade="${n.grade}"
                   data-domain-group="${domainGroupFlag}"
                   style="cursor:pointer;">
                    <rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="3" ry="3"
                          fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" ${strokeDash} />
                    <text x="${n.x + n.w / 2}" y="${n.y + n.h / 2 + fontSize * 0.37}"
                          font-size="${fontSize}" font-weight="600" fill="${textColor}" text-anchor="middle"
                          style="user-select:none; pointer-events:none;">${escapeHtml(displayName)}</text>
                </g>
            `;
        });

        svgHtml += `</g></svg>`;

        container.innerHTML = `
            <div class="keitozu-vector-container m-soft-keitozu-box">
                <div class="keitozu-vector-toolbar">
                    <div class="m-zoom-controls">
                        <span class="m-toolbar-title">🔎 表示倍率:</span>
                        <button type="button" class="m-pill-btn m-pill-sm" onclick="MCourseKeitozu.zoomSvg(1.15)">＋ 拡大</button>
                        <button type="button" class="m-pill-btn m-pill-sm" onclick="MCourseKeitozu.zoomSvg(0.85)">－ 縮小</button>
                        <button type="button" class="m-pill-btn m-pill-sm" onclick="MCourseKeitozu.fitToScreen()">画面幅</button>
                        <button type="button" class="m-pill-btn m-pill-sm" onclick="MCourseKeitozu.resetZoom()">100%</button>
                        <span id="m-keitozu-zoom-label" class="m-zoom-badge">${Math.round(state.zoom * 100)}%</span>
                    </div>
                    <div class="m-svg-legend">
                        <span class="m-legend-item"><span class="m-legend-dot is-selected"></span>選択・領域連動科目</span>
                        <span class="m-legend-item"><span class="m-legend-dot is-specialty"></span>Mコース専門科目</span>
                        <span class="m-legend-item"><span class="m-legend-dot is-regular"></span>共通・基礎科目</span>
                        <span class="m-legend-item"><span class="m-legend-dot is-unselected"></span>未履修</span>
                    </div>
                </div>
                <div id="m-keitozu-svg-viewport" class="keitozu-svg-viewport">
                    ${svgHtml}
                </div>
            </div>
        `;

        applyZoom();
        attachSvgEvents();
    }

    function attachSvgEvents() {
        const viewport = document.getElementById('m-keitozu-svg-viewport');
        if (!viewport) return;

        const nodeElements = viewport.querySelectorAll('.keitozu-vector-node');
        const lineElements = viewport.querySelectorAll('.keitozu-vector-line');

        const canHover = window.matchMedia && window.matchMedia('(hover: hover)').matches;

        let suppressNextClick = false;

        nodeElements.forEach(nodeEl => {
            const sName = nodeEl.getAttribute('data-name');
            const lName = nodeEl.getAttribute('data-lookup');
            const sGrade = parseInt(nodeEl.getAttribute('data-grade'), 10);
            const domainGroup = nodeEl.getAttribute('data-domain-group');

            if (canHover) {
                nodeEl.addEventListener('mouseenter', () => {
                    lineElements.forEach(lineEl => {
                        const f = lineEl.getAttribute('data-from');
                        const t = lineEl.getAttribute('data-to');
                        if (f === sName || t === sName || f === lName || t === lName) {
                            lineEl.classList.add('is-highlighted');
                            lineEl.parentNode.appendChild(lineEl);
                        } else {
                            lineEl.style.opacity = '0.22';
                        }
                    });
                    nodeElements.forEach(other => {
                        if (other !== nodeEl) other.style.opacity = '0.52';
                    });
                });

                nodeEl.addEventListener('mouseleave', () => {
                    lineElements.forEach(lineEl => {
                        lineEl.classList.remove('is-highlighted');
                        lineEl.style.opacity = '1';
                    });
                    nodeElements.forEach(other => {
                        other.style.opacity = '1';
                    });
                });
            }

            nodeEl.addEventListener('click', () => {
                if (suppressNextClick) {
                    suppressNextClick = false;
                    return;
                }
                openSyllabusModal(sName, lName, sGrade, domainGroup);
            });
        });

        // PC向け マウスドラッグで上下左右スクロール（余白・全体どこでもドラッグ可）
        let isMouseDown = false;
        let hasDragged = false;
        let dragStartX = 0;
        let dragStartY = 0;
        let startScrollLeft = 0;
        let startScrollTop = 0;
        let startPageScrollTop = 0;
        const pageScrollContainer = document.getElementById('view-container');

        viewport.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            isMouseDown = true;
            hasDragged = false;
            dragStartX = e.clientX;
            dragStartY = e.clientY;
            startScrollLeft = viewport.scrollLeft;
            startScrollTop = viewport.scrollTop;
            startPageScrollTop = pageScrollContainer ? pageScrollContainer.scrollTop : window.scrollY;
        });

        const onMouseMove = (e) => {
            if (!isMouseDown) return;
            const dx = e.clientX - dragStartX;
            const dy = e.clientY - dragStartY;
            if (!hasDragged && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) {
                hasDragged = true;
                viewport.classList.add('is-dragging');
            }
            if (hasDragged) {
                e.preventDefault();
                viewport.scrollLeft = startScrollLeft - dx;
                if (viewport.scrollHeight > viewport.clientHeight + 2) {
                    viewport.scrollTop = startScrollTop - dy;
                } else if (pageScrollContainer) {
                    pageScrollContainer.scrollTop = startPageScrollTop - dy;
                }
            }
        };

        const onMouseUp = () => {
            if (!isMouseDown) return;
            isMouseDown = false;
            viewport.classList.remove('is-dragging');
            if (hasDragged) {
                suppressNextClick = true;
                setTimeout(() => { suppressNextClick = false; }, 50);
            }
            hasDragged = false;
        };

        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);

        // スマホ向け 2本指ピンチズーム対応
        let pinchStartDist = 0;
        let pinchStartZoom = state.zoom;
        let pinchMidX = 0;
        let pinchMidY = 0;

        const getTouchDist = (t1, t2) => Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

        viewport.addEventListener('touchstart', (e) => {
            if (e.touches.length === 2) {
                pinchStartDist = getTouchDist(e.touches[0], e.touches[1]);
                pinchStartZoom = state.zoom;
                const rect = viewport.getBoundingClientRect();
                pinchMidX = ((e.touches[0].clientX + e.touches[1].clientX) / 2) - rect.left;
                pinchMidY = ((e.touches[0].clientY + e.touches[1].clientY) / 2) - rect.top;
            }
        }, { passive: true });

        viewport.addEventListener('touchmove', (e) => {
            if (e.touches.length === 2 && pinchStartDist > 0) {
                e.preventDefault();
                const dist = getTouchDist(e.touches[0], e.touches[1]);
                const oldZoom = state.zoom;
                const newZoom = Math.max(0.4, Math.min(2.6, pinchStartZoom * (dist / pinchStartDist)));
                if (Math.abs(newZoom - oldZoom) > 0.01) {
                    const contentX = viewport.scrollLeft + pinchMidX;
                    const contentY = viewport.scrollTop + pinchMidY;
                    const ratio = newZoom / oldZoom;
                    state.zoom = newZoom;
                    applyZoom();
                    viewport.scrollLeft = Math.max(0, contentX * ratio - pinchMidX);
                    viewport.scrollTop = Math.max(0, contentY * ratio - pinchMidY);
                }
            }
        }, { passive: false });

        viewport.addEventListener('touchend', (e) => {
            if (e.touches.length < 2) {
                pinchStartDist = 0;
            }
        }, { passive: true });
    }

    function buildSyllabusBodyHtml(subjectName, nodeName, grade) {
        const subj = findCurriculumSubject(subjectName, grade) || {
            name: subjectName,
            credits: 2,
            term: '通年',
            target_grade: grade,
            requirement: '必修'
        };
        const treeNode = findTreeNode(nodeName, subjectName) || {
            name: nodeName || subjectName,
            grade: grade,
            term: subj.term || '通年',
            prereqs: []
        };

        const effectiveName = subj.name || subjectName;
        const normName = effectiveName.split(' ').join('').split('　').join('').toLowerCase();

        let rawOverview = subj.overview || '';
        const overviews = window.M_SYLLABUS_OVERVIEWS;
        if (!rawOverview && overviews) {
            rawOverview = (overviews.by_grade_name && overviews.by_grade_name[`${grade}_${normName}`]) ||
                (overviews.by_name && overviews.by_name[normName]) || '';
        }

        let overviewSection = '';
        if (rawOverview && rawOverview.trim()) {
            const paragraphs = rawOverview.split('\n\n').map(p => p.trim()).filter(Boolean);
            const pTags = paragraphs.map(p =>
                `<p style="margin:0 0 8px 0; line-height:1.7; color:#3d352e;">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`
            ).join('');
            overviewSection = `
                <div class="m-syllabus-box">
                    <div class="m-syllabus-box-title">📖 【授業概要】</div>
                    <div class="m-syllabus-box-body">${pTags}</div>
                </div>
            `;
        }

        let rawGoals = subj.goals || '';
        const goals = window.M_SYLLABUS_GOALS;
        if (!rawGoals && goals) {
            rawGoals = (goals.by_grade_name && goals.by_grade_name[`${grade}_${normName}`]) ||
                (goals.by_name && goals.by_name[normName]) || '';
        }

        let goalsSection = '';
        if (rawGoals && rawGoals.trim()) {
            const goalLines = rawGoals.split('\n').map(l => l.trim()).filter(Boolean);
            const listItems = goalLines.map(line =>
                `<li style="margin-bottom:6px; line-height:1.6; color:#2b3a29;">${escapeHtml(line)}</li>`
            ).join('');
            goalsSection = `
                <div class="m-syllabus-box is-goals">
                    <div class="m-syllabus-box-title">🎯 【科目の達成目標】</div>
                    <ul style="margin:0; padding-left:0; list-style:none; font-size:0.84rem;">${listItems}</ul>
                </div>
            `;
        } else {
            goalsSection = `
                <div class="m-syllabus-box" style="color:#78716c; font-size:0.82rem;">
                    ℹ️ この科目の達成目標データは準備中です。
                </div>
            `;
        }

        let evalSection = '';
        if (subj.eval_method && subj.eval_method.trim()) {
            evalSection = `
                <div class="m-syllabus-box is-eval">
                    <div class="m-syllabus-box-title">📝 【成績評価の方法】</div>
                    <div style="font-size:0.82rem; line-height:1.65; color:#4b3f33;">${escapeHtml(subj.eval_method).replace(/\n/g, '<br>')}</div>
                </div>
            `;
        }

        const dpCode = subj.dp || treeNode.cp || '-';
        const creditType = subj.credit_type || '履修単位';
        const prereqsHtml = (treeNode.prereqs && treeNode.prereqs.length > 0)
            ? `<span style="color:#3a833d; font-weight:600;">${escapeHtml(treeNode.prereqs.join('、'))}</span>`
            : '<span style="color:#8c857b;">なし（直接履修可能）</span>';

        return `
            <table class="m-syllabus-table">
                <tr><th>配当年次</th><td>第${subj.target_grade || grade}学年 (${escapeHtml(subj.term || treeNode.term || '通年')})</td></tr>
                <tr><th>単位数・区分</th><td>${subj.credits || 2} 単位 / ${escapeHtml(subj.requirement || '必修')} ${subj.is_mandatory_acquisition ? '<span class="m-badge-warn">必修得科目</span>' : ''}</td></tr>
                <tr><th>単位種別</th><td><span class="m-badge-soft">${escapeHtml(creditType)}</span></td></tr>
                <tr><th>カリキュラム区分</th><td>${escapeHtml(treeNode.cp || subj.category || '-')}</td></tr>
                <tr>
                    <th>卒業要件</th>
                    <td>
                        <span class="m-badge-dp">${escapeHtml(dpCode)}</span>
                        ${subj.is_sdgs ? '<span class="m-badge-sdgs">🌱 SDGs科目</span>' : ''}
                    </td>
                </tr>
                <tr><th>前提科目</th><td>${prereqsHtml}</td></tr>
            </table>
            ${overviewSection}
            ${goalsSection}
            ${evalSection}
            <div class="m-syllabus-advice">
                <strong>💡 履修アドバイス:</strong><br>
                ${subj.is_mandatory_acquisition ? 'この科目は<strong>必修得科目</strong>です。単位を落とすと進級・卒業できません。計画的に学習を進めましょう。<br>' : ''}
                ${treeNode.prereqs && treeNode.prereqs.length > 0
                    ? `先行科目（<strong>${escapeHtml(treeNode.prereqs.join('</strong>、<strong>'))}</strong>）の理解が本科目の修得につながります。`
                    : '基礎・専門のつながりを意識しながら主体的に学びましょう。'}
            </div>
        `;
    }

    function openSyllabusModal(nodeName, lookupName, grade, domainGroup) {
        const backdrop = document.getElementById('m-keitozu-modal-backdrop');
        const content = document.getElementById('m-keitozu-modal-content');
        if (!backdrop || !content) return;

        const fieldMeta = getFieldMeta(state.selectedField);
        let switcherHtml = '';
        let initialSubject = lookupName;

        if (domainGroup === 'g4' || domainGroup === 'g5') {
            const domainList = [fieldMeta.g4Subject, ...fieldMeta.g5Subjects];
            initialSubject = lookupName;
            switcherHtml = `
                <div class="m-modal-domain-switcher">
                    <div class="m-modal-domain-label">${fieldMeta.icon} ${fieldMeta.label}の開講科目を切り替え:</div>
                    <div class="m-btn-group">
                        ${domainList.map((dName, idx) => `
                            <button type="button"
                                class="m-pill-btn m-pill-sm ${dName === initialSubject ? 'is-active' : ''}"
                                onclick="MCourseKeitozu.switchModalSubject(this, '${escapeHtml(dName)}', '${escapeHtml(nodeName)}', ${idx === 0 ? 4 : 5})">${escapeHtml(dName)} (${idx === 0 ? '4年' : '5年'})</button>
                        `).join('')}
                    </div>
                </div>
            `;
        }

        let headingTitle = initialSubject;
        if (nodeName === '芸術' || nodeName === '選択芸術') {
            headingTitle = `芸術（選択: ${initialSubject}）`;
        } else if (nodeName === '外国語選択' || nodeName === '語学系選択科目') {
            headingTitle = `外国語選択（選択: ${initialSubject}）`;
        } else if (nodeName.includes('人文社会')) {
            headingTitle = `人文社会科学系選択（選択: ${initialSubject}）`;
        } else if (nodeName.includes('周辺領域')) {
            headingTitle = `周辺領域分野基礎科目（${initialSubject}）`;
        } else if (domainGroup === 'g4' || domainGroup === 'g5') {
            headingTitle = `${fieldMeta.label}：${initialSubject}`;
        }

        content.innerHTML = `
            <div class="m-modal-header">
                <h3 id="m-modal-subject-title">📘 ${escapeHtml(headingTitle)}</h3>
            </div>
            ${switcherHtml}
            <div id="m-modal-syllabus-body">
                ${buildSyllabusBodyHtml(initialSubject, nodeName, domainGroup === 'g5' ? 5 : (domainGroup === 'g4' ? 4 : grade))}
            </div>
            <div class="m-modal-footer">
                <button type="button" class="m-pill-btn is-active" onclick="MCourseKeitozu.closeSyllabusModal()">閉じる</button>
            </div>
        `;

        backdrop.style.display = 'flex';
    }

    function switchModalSubject(btnEl, subjectName, nodeName, grade) {
        const parent = btnEl.closest('.m-modal-domain-switcher');
        if (parent) {
            parent.querySelectorAll('.m-pill-btn').forEach(b => b.classList.remove('is-active'));
            btnEl.classList.add('is-active');
        }
        const fieldMeta = getFieldMeta(state.selectedField);
        const titleEl = document.getElementById('m-modal-subject-title');
        if (titleEl) {
            titleEl.textContent = `📘 ${fieldMeta.label}：${subjectName}`;
        }
        const bodyEl = document.getElementById('m-modal-syllabus-body');
        if (bodyEl) {
            bodyEl.innerHTML = buildSyllabusBodyHtml(subjectName, nodeName, grade);
        }
    }

    function closeSyllabusModal() {
        const backdrop = document.getElementById('m-keitozu-modal-backdrop');
        if (backdrop) backdrop.style.display = 'none';
    }

    function renderAll() {
        renderControls();
        renderSvg();
    }

    let resizeObserver = null;

    function init() {
        if (!state.initialized) {
            state.initialized = true;
            document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape') closeSyllabusModal();
            });
            window.addEventListener('resize', applyZoom);
            if (typeof ResizeObserver !== 'undefined') {
                resizeObserver = new ResizeObserver(() => applyZoom());
            }
        }
        renderAll();
        const viewEl = document.getElementById('m-course-classes-view');
        if (resizeObserver && viewEl) {
            resizeObserver.disconnect();
            resizeObserver.observe(viewEl);
        }
    }

    return {
        init,
        setField,
        setArt,
        setBousaiGrade,
        setLang4,
        setJinbun5,
        toggleGendaiButsuri,
        toggleProfOpt,
        toggleControls,
        zoomSvg,
        resetZoom,
        fitToScreen,
        openSyllabusModal,
        switchModalSubject,
        closeSyllabusModal
    };
})();
