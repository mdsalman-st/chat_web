/**
 * TEST-SELECT.JS — MAJID Subject & Chapter Selection Flow
 * Reads student's saved academic profile (never re-asking board/class/medium).
 * Only displays subjects enrolled by the student.
 * Dynamically queries board-specific chapters with phase cutoffs.
 */

(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let currentProfile = {};
  let currentSubjectCode = null;
  let activeMode = 'chapter'; // 'chapter' or 'full'
  let pollingInterval = null; // Global scope for polling
  let pollingGeneration = 0;
  let activePreparationJobId = null;

  function stopQuestionPolling(cancelRemote = false) {
    if (pollingInterval) clearInterval(pollingInterval);
    pollingInterval = null;
    pollingGeneration++;
    if (cancelRemote && activePreparationJobId) {
      const jobToCancel = activePreparationJobId;
      activePreparationJobId = null;
      API.tests.cancelJob(jobToCancel);
    }
  }

  window.setTestMode = function (mode) {
    activeMode = mode;
    const cardCh = $('modeCardChapter');
    const cardFull = $('modeCardFull');
    const secCh = $('chapterSection');
    const secFull = $('fullPaperSection');

    if (mode === 'chapter') {
      cardCh?.classList.add('border-cyan-500/40', 'bg-cyan-500/[0.04]');
      cardCh?.classList.remove('opacity-75');
      cardFull?.classList.remove('border-blue-500/40', 'bg-blue-500/[0.04]');
      cardFull?.classList.add('opacity-75');
      secCh?.classList.remove('hidden');
      secFull?.classList.add('hidden');
      loadChapters();
    } else {
      cardFull?.classList.add('border-blue-500/40', 'bg-blue-500/[0.04]');
      cardFull?.classList.remove('opacity-75');
      cardCh?.classList.remove('border-cyan-500/40', 'bg-cyan-500/[0.04]');
      cardCh?.classList.add('opacity-75');
      secFull?.classList.remove('hidden');
      secCh?.classList.add('hidden');
      loadOfficialPapers();
    }
  };

  async function loadChapters() {
    const listGrid = $('chapterListGrid');
    const countLabel = $('chapterCountLabel');
    const phaseSelect = $('phaseFilter');
    const phase = phaseSelect ? phaseSelect.value : null;

    if (!listGrid || !currentSubjectCode) return;

    // FIX 1: Race Condition Guard (Save current subject before API call)
    const subjectAtRequest = currentSubjectCode;

    listGrid.innerHTML = `
      <div class="text-center py-8">
        <div class="w-6 h-6 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin mx-auto mb-2"></div>
        <p class="text-xs text-slate-400">Loading syllabus chapters…</p>
      </div>
    `;

    try {
      const res = await API.tests.getChapters(
        currentProfile.board || 'ncert_default',
        currentProfile.classLevel || '10',
        currentSubjectCode,
        currentProfile.stream || null,
        phase,
        currentProfile.medium || 'Hindi'
      );

      // FIX 1: Agar response aate-aate user ne subject change kar diya, toh purana data discard karo
      if (currentSubjectCode !== subjectAtRequest) return;

      const chapters = res.chapters || [];
      if (countLabel) {
        countLabel.textContent = `${chapters.length} chapters in syllabus • ${currentProfile.formattedBadge}`;
      }

      if (chapters.length === 0) {
        if (countLabel) {
          countLabel.textContent = `Coming Soon • ${currentProfile.formattedBadge || ''}`;
        }
        listGrid.innerHTML = `
          <div class="p-10 text-center rounded-2xl bg-white/[0.02] border border-cyan-500/20">
            <span class="inline-block px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-amber-500/15 text-amber-300 border border-amber-500/30 mb-3">
              Coming Soon
            </span>
            <h4 class="text-base font-bold text-white mb-1.5">This subject is coming soon for your board</h4>
            <p class="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
              We are currently adding official board-specific books and chapters for this subject. Meanwhile, you can practice all other subjects in your syllabus.
            </p>
          </div>
        `;
        return;
      }

      const userMedium = (currentProfile.medium || 'Hindi').toLowerCase();
      listGrid.innerHTML = chapters.map((ch) => {
        const isLive = ch.isLive || ch.statusLabel === 'Live';
        // Show primary title based on user medium, secondary title in the other language
        const primaryTitle = ch.title || ch.hindiTitle || '';
        const secondaryTitle = (primaryTitle === ch.hindiTitle) ? '' : (ch.hindiTitle || '');
        return `
          <div class="p-4 rounded-xl bg-white/[0.02] border border-white/[0.06] hover:border-cyan-500/30 transition flex flex-col sm:flex-row sm:items-center justify-between gap-3 group">
            <div class="flex items-start gap-3">
              <span class="w-8 h-8 rounded-lg bg-cyan-500/10 border border-cyan-500/20 text-cyan-400 font-bold text-xs flex items-center justify-center shrink-0">
                ${ch.chapterNumber < 10 ? '0' + ch.chapterNumber : ch.chapterNumber}
              </span>
              <div>
                <h4 class="text-sm font-bold text-white group-hover:text-cyan-300 transition-colors">
                  ${esc(primaryTitle)}
                </h4>
                ${secondaryTitle ? `<p class="text-xs text-slate-400 mt-0.5">${esc(secondaryTitle)}</p>` : ''}
                <div class="flex items-center gap-2 mt-1.5">
                  <span class="text-[10px] text-slate-500 font-medium capitalize">
                    Cutoff: ${ch.phaseCutoff ? ch.phaseCutoff.replace('_', ' ') : 'Annual'}
                  </span>
                  <span class="text-slate-600">•</span>
                  <span class="text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                    isLive ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/25' : 'bg-slate-500/15 text-slate-400 border border-slate-500/25'
                  }">
                    ${isLive ? 'Live' : 'Coming soon'}
                  </span>
                </div>
              </div>
            </div>

            <div class="flex flex-col sm:flex-row items-end sm:items-center gap-2 self-end sm:self-center shrink-0">
              <button onclick="startChapterTest(${ch.chapterNumber}, '${encodeURIComponent(ch.title)}')"
                      class="px-4 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500 text-cyan-300 hover:text-ink-950 font-bold text-xs border border-cyan-500/30 hover:border-transparent transition-all flex items-center gap-1.5">
                <span>Start Practice</span>
                <span>→</span>
              </button>
              <button onclick="startChapterTest(${ch.chapterNumber}, '${encodeURIComponent(ch.title)}', true)"
                      title="10 MCQs, automatically scored as soon as you submit"
                      class="px-4 py-2 rounded-xl bg-emerald-500/10 hover:bg-emerald-500 text-emerald-300 hover:text-ink-950 font-bold text-xs border border-emerald-500/25 hover:border-transparent transition-all flex items-center gap-1.5">
                <span>10 MCQ Practice</span>
                <span>→</span>
              </button>
            </div>
          </div>
        `;
      }).join('');

    } catch (err) {
      console.error('loadChapters error:', err);
      if (currentSubjectCode !== subjectAtRequest) return; // Safety check on error too
      listGrid.innerHTML = `
        <div class="p-6 text-center text-xs text-red-400">
          Failed to load chapters: ${err.message || 'Server error'}
        </div>
      `;
    }
  }

  window.selectSubject = function (code) {
    currentSubjectCode = code;
    document.querySelectorAll('.subject-tab-btn').forEach((btn) => {
      const match = btn.getAttribute('data-code') === code;
      btn.classList.toggle('bg-cyan-500/20', match);
      btn.classList.toggle('border-cyan-500/50', match);
      btn.classList.toggle('text-white', match);
      btn.classList.toggle('bg-white/[0.02]', !match);
      btn.classList.toggle('border-white/10', !match);
      btn.classList.toggle('text-slate-300', !match);
    });

    if (activeMode === 'full') {
      loadOfficialPapers();
    } else {
      loadChapters();
    }
  };

  window.loadOfficialPapers = async function () {
    const listGrid = $('paperListGrid');
    const countLabel = $('paperCountLabel');
    const phaseSelect = $('paperPhaseFilter');
    const yearSelect = $('paperYearFilter');
    
    const phase = phaseSelect ? phaseSelect.value : null;
    const year = yearSelect ? yearSelect.value : null;

    if (!listGrid || !currentSubjectCode) return;

    // FIX 1: Race Condition Guard for Full Papers
    const subjectAtRequest = currentSubjectCode;

    listGrid.innerHTML = `
      <div class="text-center py-8">
        <div class="w-6 h-6 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin mx-auto mb-2"></div>
        <p class="text-xs text-slate-400">Loading official board papers…</p>
      </div>
    `;

    try {
      // 1. Fetch from API (Phase filter backend se hota hai)
      const res = await API.tests.getAvailablePapers(currentSubjectCode, phase);
      
      if (currentSubjectCode !== subjectAtRequest) return; // Discard stale response

      let papers = res.papers || [];

      // 👇 NAYA LOGIC: Years ko dynamically populate karo 👇
      if (yearSelect) {
        const availableYears = [...new Set(papers.map(p => p.year))].sort((a, b) => b - a);
        const currentSelectedYear = yearSelect.value;

        yearSelect.innerHTML = `<option value="">All Years</option>` + 
          availableYears.map(y => `<option value="${y}">${y}</option>`).join('');

        // Restore selection if still valid
        if (currentSelectedYear && availableYears.includes(Number(currentSelectedYear))) {
          yearSelect.value = currentSelectedYear;
        }
      }
      // 👆 NAYA LOGIC KHATAM 👆

      // 2. Apply Year filter client-side
      const activeYear = yearSelect ? yearSelect.value : null;
      if (activeYear) {
        papers = papers.filter(p => String(p.year) === String(activeYear));
      }

      if (countLabel) {
        countLabel.textContent = `${papers.length} official papers available • ${currentProfile.formattedBadge || ''}`;
      }

      if (papers.length === 0) {
        listGrid.innerHTML = `
          <div class="p-8 text-center rounded-xl bg-white/[0.01] border border-white/5">
            <div class="text-3xl mb-2">📜</div>
            <p class="text-sm font-semibold text-slate-300 mb-1">No official papers available for this filter</p>
            <p class="text-xs text-slate-500 max-w-md mx-auto">
              Only board exam papers whose scheduled dates have passed are published, protecting curriculum integrity. Try changing the exam phase or year filter.
            </p>
          </div>
        `;
        return;
      }

      listGrid.innerHTML = papers.map((p) => {
        const mvviCount = p.mvviCount || 0;
        const vviCount = p.vviCount || 0;
        const setLabel = p.setCode ? `Set ${p.setCode}` : '';
        const phaseLabel = (p.examPhase || 'Annual').replace('_', ' ').toUpperCase();

        return `
          <div class="p-5 rounded-2xl bg-white/[0.02] border border-white/[0.06] hover:border-blue-500/30 transition flex flex-col md:flex-row md:items-center justify-between gap-4 group">
            <div class="flex-1 min-w-0">
              <div class="flex flex-wrap items-center gap-2 mb-2">
                <span class="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-blue-500/20 text-blue-300 border border-blue-500/30">
                  ${p.year}
                </span>
                <span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-white/[0.05] text-slate-300 border border-white/10 uppercase tracking-wider">
                  ${phaseLabel}
                </span>
                ${setLabel ? `
                  <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/20 text-purple-300 border border-purple-500/30">
                    ${setLabel}
                  </span>
                ` : ''}
                ${mvviCount > 0 ? `
                  <span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center gap-1">
                    🔥 ${mvviCount} MVVI
                  </span>
                ` : ''}
                ${vviCount > 0 ? `
                  <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 flex items-center gap-1">
                    ⭐ ${vviCount} VVI
                  </span>
                ` : ''}
              </div>

              <h4 class="text-base font-bold text-white group-hover:text-blue-300 transition-colors">
                ${esc(p.paperCode)}
              </h4>

              <div class="flex flex-wrap items-center gap-3 text-xs text-slate-400 mt-2">
                <span>📝 ${p.totalQuestions} Questions</span>
                <span class="text-slate-600">•</span>
                <span>🎯 ${p.totalMarks} Marks</span>
                ${p.sourceCreditText ? `
                  <span class="text-slate-600">•</span>
                  <span class="text-slate-500 text-[11px] truncate max-w-xs" title="${esc(p.sourceCreditText)}">
                    🏛️ ${esc(p.sourceCreditText)}
                  </span>
                ` : ''}
              </div>
            </div>

            <div class="flex items-center gap-2 shrink-0">
              <button onclick="startOfficialPaper('${esc(p.paperId)}')"
                      class="px-5 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 text-ink-950 font-bold text-xs shadow-lg shadow-blue-500/20 transition-all flex items-center gap-1.5 cursor-pointer">
                <span>Start Full Exam</span>
                <span>→</span>
              </button>
            </div>
          </div>
        `;
      }).join('');
    } catch (err) {
      console.error('loadOfficialPapers error:', err);
      if (currentSubjectCode !== subjectAtRequest) return;
      listGrid.innerHTML = `
        <div class="p-6 text-center text-xs text-red-400">
          Failed to load official papers: ${err.message || 'Server error'}
        </div>
      `;
    }
  };

  window.startOfficialPaper = function (paperId) {
    const isHardMode = !!$('hardModeToggle')?.checked;
    window.location.href = `test-live.html?paperId=${encodeURIComponent(paperId)}&subject=${encodeURIComponent(currentSubjectCode)}${isHardMode ? '&hard=1' : ''}`;
  };

  window.stopQuestionPolling = stopQuestionPolling;
  window.closeLazyModal = function () {
    stopQuestionPolling(true);
    $('lazySetupModal')?.classList.add('hidden');
  };

  window.startChapterTest = async function (chapterNumber, rawTitle, mcqOnly = false) {
    const isHardMode = !!$('hardModeToggle')?.checked;
    const modal = $('lazySetupModal');
    const pBar = $('lazyProgressBar');
    const pPercent = $('lazyProgressPercent');
    const pMsg = $('lazyProgressMsg');

    stopQuestionPolling();
    const currentPollingGeneration = pollingGeneration;

    try {
      // 1. Ask backend if questions exist or need lazy loading setup
      const prepare = mcqOnly
        ? API.tests.prepareChapterMcqPractice.bind(API.tests)
        : API.tests.prepareChapter.bind(API.tests);
      const res = await prepare({
        subjectCode: currentSubjectCode,
        chapterNumber: Number(chapterNumber),
        isHardMode,
      });

      const minimumQuestions = Number(res.minStartCount) || 3;
      const jobId = res.generationJobId || res.jobId || res.job?.id;
      if (res.ready || Number(res.availableCount) >= minimumQuestions || Number(res.verifiedCount) >= minimumQuestions) {
        // Questions are ready! Open Live Test runner directly
        const jobQuery = jobId ? `&jobId=${encodeURIComponent(jobId)}` : '';
        const typeQuery = mcqOnly ? '&testType=chapter_mcq_practice' : '';
        window.location.href = `test-live.html?subject=${encodeURIComponent(currentSubjectCode)}&chapter=${encodeURIComponent(chapterNumber)}${isHardMode ? '&hard=1' : ''}${jobQuery}${typeQuery}`;
        return;
      }

      if (!jobId) {
        throw new Error('Question generation started but the generated job reference was missing. Please retry.');
      }
      activePreparationJobId = jobId;

      // 2. Open lazy loading setup dialog and poll background job
      if (modal) {
        modal.classList.remove('hidden');
        if (pBar) pBar.style.width = '20%';
        if (pPercent) pPercent.textContent = '20%';
        if (pMsg) pMsg.textContent = 'AI is preparing questions… (takes ~15-20s)';
      }

      let requestInFlight = false;
      let pollTick = 0;

      pollingInterval = setInterval(async () => {
        if (requestInFlight || currentPollingGeneration !== pollingGeneration) return;
        requestInFlight = true;
        pollTick++;

        try {
          const jobRes = await API.tests.getJobStatus(jobId);
          if (currentPollingGeneration !== pollingGeneration) return;
          const job = jobRes.job;
          if (!job) return;

          const estimatedProgress = Math.min(88, 20 + pollTick * 7);
          const progressValue = Math.max(estimatedProgress, Number(job.progressPercent) || 0);
          if (pBar) pBar.style.width = progressValue + '%';
          if (pPercent) pPercent.textContent = progressValue + '%';
          
          const animatedMsgs = [
            'AI is crafting questions according to board syllabus…',
            'Generating Hindi & English bilingual translations…',
            'Validating options and curriculum accuracy…',
            'Finalizing questions, almost ready…'
          ];
          if (pMsg) {
            pMsg.textContent = (job.progressMessage && !job.progressMessage.includes('Waiting for question generation'))
              ? job.progressMessage
              : animatedMsgs[pollTick % animatedMsgs.length];
          }

          const availableCount = Math.max(
            Number(job.availableCount) || 0,
            Number(job.verifiedCount) || 0,
          );
          if (availableCount >= minimumQuestions || job.status === 'completed') {
            stopQuestionPolling();
            if (pBar) pBar.style.width = '100%';
            if (pPercent) pPercent.textContent = '100%';
            if (pMsg) pMsg.textContent = 'Questions are ready! Launching your test…';
            const jobQuery = jobId ? `&jobId=${encodeURIComponent(jobId)}` : '';
            const typeQuery = mcqOnly ? '&testType=chapter_mcq_practice' : '';
            setTimeout(() => {
              window.location.href = `test-live.html?subject=${encodeURIComponent(currentSubjectCode)}&chapter=${encodeURIComponent(chapterNumber)}${isHardMode ? '&hard=1' : ''}${jobQuery}${typeQuery}`;
            }, 750);
            return;
          } else if (job.status === 'failed') {
            stopQuestionPolling();
            const friendlyError = /not enough questions generated|question generation failed|temporarily unavailable|rate limit|high demand|temporary outage/i.test(String(job.error || ''))
              ? 'The AI question engine is temporarily overloaded. Please try again in a moment.'
              : (job.error || 'Failed to generate questions. Please try again in a little while.');
            alert(friendlyError);
            modal?.classList.add('hidden');
          }
        } catch (e) {
          if (currentPollingGeneration !== pollingGeneration) return;
          console.warn('Polling error:', e);
        } finally {
          requestInFlight = false;
        }
      }, 2000);

    } catch (err) {
      alert(err.message || 'Could not prepare test questions');
      modal?.classList.add('hidden');
    }
  };

  async function init() {
    if (!API.Token.exists()) {
      window.location.href = 'auth.html';
      return;
    }

    const badgeLine = $('tsAcademicLine');
    const tabsWrap = $('subjectTabs');
    const phaseSelect = $('phaseFilter');
    const fallbackWrap = $('fallbackNoticeWrap');
    const fallbackText = $('fallbackNoticeText');

    try {
      // 1) Fetch student academic profile
      const profRes = await API.tests.getProfile();
      currentProfile = profRes.profile || {};

      if (badgeLine && currentProfile.formattedBadge) {
        badgeLine.textContent = currentProfile.formattedBadge;
      }

      if (currentProfile.isUsingFallback && fallbackWrap) {
        fallbackWrap.classList.remove('hidden');
        if (fallbackText) fallbackText.textContent = currentProfile.fallbackNotice || 'Applied NCERT default curriculum.';
      }

      // 2) Populate subjects tabs (only enrolled subjects!)
      const enrolledSubjects = currentProfile.selectedSubjects || [];
      if (enrolledSubjects.length === 0) {
        if (tabsWrap) {
          tabsWrap.innerHTML = `
            <div class="p-4 rounded-xl bg-amber-500/[0.08] border border-amber-500/20 text-xs text-amber-200">
              No subjects enrolled yet. Please configure your subjects in <a href="settings.html" class="underline font-bold">Settings</a>.
            </div>
          `;
        }
        return;
      }

      // Read pre-selected subject from URL ?subject=sci
      const urlParams = new URLSearchParams(window.location.search);
      const urlSubject = urlParams.get('subject');
      const urlMode = urlParams.get('mode');

      currentSubjectCode = urlSubject && enrolledSubjects.some((s) => s.code === urlSubject)
        ? urlSubject
        : enrolledSubjects[0].code;

      if (tabsWrap) {
        tabsWrap.innerHTML = enrolledSubjects.map((sub) => {
          const isSelected = sub.code === currentSubjectCode;
          return `
            <button onclick="selectSubject('${esc(sub.code)}')" data-code="${esc(sub.code)}"
                    class="subject-tab-btn flex items-center gap-2 px-4 py-2.5 rounded-xl border text-xs font-bold transition-all ${
                      isSelected
                        ? 'bg-cyan-500/20 border-cyan-500/50 text-white shadow-[0_0_15px_rgba(34,211,238,0.2)]'
                        : 'bg-white/[0.02] border-white/10 text-slate-300 hover:border-white/20'
                    }">
              <span>${sub.icon || '📚'}</span>
              <span>${esc(sub.name)}</span>
            </button>
          `;
        }).join('');
      }

      phaseSelect?.addEventListener('change', loadChapters);

      if (urlMode === 'full') {
        window.setTestMode('full');
      } else {
        loadChapters();
      }

    } catch (err) {
      console.error('Init error:', err);
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();