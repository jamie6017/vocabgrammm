import React, { useState, useEffect, useMemo } from 'react';
import * as LucideIcons from 'lucide-react';

// 解構需要的圖標
const { 
  Settings, CheckCircle, Filter, BarChart2, Upload, Heart, 
  MessageCircle, Bookmark, MoreHorizontal, Home, Volume2, 
  Eye, Trash2, Zap, Search, CheckSquare, Square, ChevronDown 
} = LucideIcons;

const App = () => {
  // --- 狀態管理 ---
  const [view, setView] = useState('study'); 
  const [words, setWords] = useState([]);
  const [dailyTarget, setDailyTarget] = useState(20);
  const [masteredIds, setMasteredIds] = useState(new Set()); 
  const [progress, setProgress] = useState({}); 
  const [isLoaded, setIsLoaded] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [showDefinition, setShowDefinition] = useState(false);
  const [importStatus, setImportStatus] = useState('等待上傳 10000word.csv');
  const [searchTerm, setSearchTerm] = useState('');
  const [displayLimit, setDisplayLimit] = useState(100);

  const REVIEW_INTERVALS = [0, 1, 2, 4, 7, 15, 30];

  // --- 初始化與數據持久化 ---
  useEffect(() => {
    const savedMastered = localStorage.getItem('voca_mastered');
    const savedProgress = localStorage.getItem('voca_progress');
    const savedSettings = localStorage.getItem('voca_settings');
    const savedWords = localStorage.getItem('voca_raw_words');

    if (savedMastered) try { setMasteredIds(new Set(JSON.parse(savedMastered))); } catch(e) {}
    if (savedProgress) try { setProgress(JSON.parse(savedProgress)); } catch(e) {}
    if (savedSettings) try { setDailyTarget(JSON.parse(savedSettings).dailyTarget || 20); } catch(e) {}
    if (savedWords) {
      try {
        const parsed = JSON.parse(savedWords);
        if (parsed?.length > 0) {
          setWords(parsed);
          setIsLoaded(true);
        }
      } catch(e) {}
    }
  }, []);

  useEffect(() => {
    localStorage.setItem('voca_mastered', JSON.stringify(Array.from(masteredIds)));
    localStorage.setItem('voca_progress', JSON.stringify(progress));
    localStorage.setItem('voca_settings', JSON.stringify({ dailyTarget }));
  }, [masteredIds, progress, dailyTarget]);

  // --- 語音功能 ---
  const speak = (text) => {
    if (!window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US';
    utterance.rate = 0.9;
    window.speechSynthesis.speak(utterance);
  };

  // --- CSV 解析邏輯 ---
  const parseCSV = (text) => {
    try {
      const rows = [];
      let currentRow = [];
      let currentField = '';
      let inQuotes = false;

      for (let i = 0; i < text.length; i++) {
        const char = text[i];
        if (char === '"') {
          if (inQuotes && text[i+1] === '"') { currentField += '"'; i++; } 
          else inQuotes = !inQuotes;
        } else if (char === ',' && !inQuotes) {
          currentRow.push(currentField.trim());
          currentField = '';
        } else if ((char === '\r' || char === '\n') && !inQuotes) {
          if (currentField || currentRow.length > 0) {
            currentRow.push(currentField.trim());
            rows.push(currentRow);
            currentField = '';
            currentRow = [];
          }
        } else {
          currentField += char;
        }
      }
      
      const formattedData = rows.slice(1)
        .filter(row => row.length >= 3 && row[0])
        .map((row, index) => ({
          id: index, 
          word: row[0], 
          phonetic: row[1] || '', 
          definition: (row[2] || '').replace(/\\n/g, '\n'), 
          sentence: (row[3] || '').replace(/\\n/g, '\n'), 
          frequency: parseInt(row[4]) || 0 
        }));

      setWords(formattedData);
      setIsLoaded(true);
      localStorage.setItem('voca_raw_words', JSON.stringify(formattedData));
    } catch (error) {
      setImportStatus('CSV 解析失敗：' + error.message);
    }
  };

  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        const view = new Uint8Array(event.target.result);
        const text = new TextDecoder('utf-8').decode(view);
        parseCSV(text);
      };
      reader.readAsArrayBuffer(file);
    }
  };

  // --- 遺忘曲線核心算法 ---
  const todayTasks = useMemo(() => {
    if (!words.length) return [];
    const now = Date.now();
    const msInDay = 86400000;

    // 1. 找出需要複習的 (根據間隔)
    const toReview = words.filter(w => {
      const p = progress[w.id];
      if (!p || masteredIds.has(w.id)) return false;
      return (now - p.lastReview) / msInDay >= REVIEW_INTERVALS[p.stage];
    });

    // 2. 如果複習不夠，補足新詞
    const newWords = [];
    if (toReview.length < dailyTarget) {
      const limit = dailyTarget - toReview.length;
      for (let w of words) {
        if (!progress[w.id] && !masteredIds.has(w.id)) {
          newWords.push(w);
          if (newWords.length >= limit) break;
        }
      }
    }
    return [...toReview, ...newWords];
  }, [words, progress, masteredIds, dailyTarget]);

  // --- 統計計算 ---
  const stats = useMemo(() => {
    const stageCounts = [0, 0, 0, 0, 0, 0, 0];
    Object.values(progress).forEach(p => {
      if (p.stage < stageCounts.length) stageCounts[p.stage]++;
    });
    return {
      mastered: masteredIds.size,
      learning: Object.keys(progress).length,
      total: words.length,
      stageCounts
    };
  }, [progress, masteredIds, words]);

  const handleAction = (type) => {
    const currentWord = todayTasks[currentIndex];
    const now = Date.now();

    if (type === 'mastered') {
      setMasteredIds(prev => new Set(prev).add(currentWord.id));
    } else if (type === 'known') {
      const current = progress[currentWord.id] || { stage: 0 };
      const nextStage = Math.min(current.stage + 1, REVIEW_INTERVALS.length - 1);
      setProgress(prev => ({ ...prev, [currentWord.id]: { stage: nextStage, lastReview: now } }));
    } else if (type === 'forgot') {
      setProgress(prev => ({ ...prev, [currentWord.id]: { stage: 1, lastReview: now } }));
    }

    if (currentIndex < todayTasks.length - 1) {
      setCurrentIndex(prev => prev + 1);
      setShowDefinition(false);
    } else {
      setView('stats');
    }
  };

  return (
    <div className="flex flex-col h-screen bg-black text-white font-sans max-w-md mx-auto border-x border-zinc-800 shadow-2xl overflow-hidden">
      {/* Header */}
      <header className="p-4 border-b border-zinc-800 flex justify-between items-center bg-black/80 backdrop-blur-md sticky top-0 z-30">
        <h1 className="text-2xl font-bold italic tracking-tighter brand-script" style={{ fontFamily: 'serif' }}>vocabgram</h1>
        <div className="flex items-center gap-3">
           <div className="flex flex-col items-end">
              <span className="text-[10px] text-zinc-500 font-bold uppercase leading-none">Today</span>
              <span className="text-sm font-black text-indigo-400 leading-none">{todayTasks.length - currentIndex} left</span>
           </div>
           <Zap size={20} className="text-yellow-400 fill-yellow-400" />
        </div>
      </header>

      <main className="flex-1 overflow-y-auto custom-scrollbar">
        {!isLoaded ? (
          <div className="flex flex-col items-center justify-center h-full p-8 text-center space-y-6">
            <div className="w-20 h-20 bg-gradient-to-tr from-yellow-400 via-pink-500 to-purple-600 rounded-3xl flex items-center justify-center p-0.5 animate-pulse">
              <div className="bg-black w-full h-full rounded-[22px] flex items-center justify-center">
                <Upload size={32} />
              </div>
            </div>
            <div>
              <h2 className="text-xl font-bold mb-2">同步你的遺忘曲線</h2>
              <p className="text-zinc-500 text-sm leading-relaxed">{importStatus}</p>
            </div>
            <label className="bg-white text-black px-10 py-4 rounded-xl font-black cursor-pointer hover:bg-zinc-200 transition-all active:scale-95">
              選擇 10000word.csv
              <input type="file" accept=".csv" onChange={handleFileUpload} className="hidden" />
            </label>
          </div>
        ) : (
          <div className="pb-24">
            {view === 'study' && (
              todayTasks.length > 0 && todayTasks[currentIndex] ? (
                <div className="animate-in fade-in slide-in-from-bottom-2 duration-500">
                  <div className="relative aspect-square bg-zinc-900 flex flex-col items-center justify-center border-b border-zinc-800 p-8 overflow-hidden">
                    <h2 className="text-5xl font-black tracking-tight mb-4 text-center break-words w-full cursor-pointer hover:scale-105 transition-transform" onClick={() => speak(todayTasks[currentIndex].word)}>
                      {todayTasks[currentIndex].word}
                    </h2>
                    <div className="flex items-center gap-2 bg-black/40 px-3 py-1 rounded-full">
                      <p className="text-zinc-400 text-sm font-medium">{todayTasks[currentIndex].phonetic}</p>
                      <Volume2 size={16} className="text-indigo-400 cursor-pointer" onClick={() => speak(todayTasks[currentIndex].word)} />
                    </div>
                    <div className="absolute top-4 right-4 bg-indigo-600/20 text-indigo-400 px-2 py-0.5 rounded text-[10px] font-bold">
                      STAGE {progress[todayTasks[currentIndex].id]?.stage || 0}
                    </div>
                  </div>

                  <div className="p-6 space-y-4">
                    <div className="flex gap-6 items-center">
                      <Heart size={30} className={showDefinition ? "text-red-500 fill-red-500" : "text-white cursor-pointer"} onClick={() => setShowDefinition(!showDefinition)} />
                      <MessageCircle size={30} className="cursor-pointer text-zinc-300" onClick={() => speak(todayTasks[currentIndex].word)} />
                      <Bookmark size={30} className="ml-auto text-zinc-300" />
                    </div>

                    <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-500">
                      <Eye size={14} />
                      <span>{todayTasks[currentIndex].frequency?.toLocaleString()} 核心頻次</span>
                    </div>

                    {showDefinition ? (
                      <div className="bg-zinc-900/50 p-5 rounded-2xl border border-zinc-800 space-y-5 animate-in zoom-in-95 duration-300">
                        <div>
                          <span className="text-[10px] font-black text-indigo-400 uppercase tracking-widest block mb-1">解釋 Definition</span>
                          <p className="text-lg leading-relaxed text-zinc-100 font-medium">{todayTasks[currentIndex].definition}</p>
                        </div>
                        {todayTasks[currentIndex].sentence && (
                          <div>
                            <span className="text-[10px] font-black text-pink-400 uppercase tracking-widest block mb-1">情境 Context</span>
                            <p className="text-sm text-zinc-400 italic leading-snug">{todayTasks[currentIndex].sentence}</p>
                          </div>
                        )}
                        <div className="grid grid-cols-2 gap-3 pt-2">
                          <button onClick={() => handleAction('forgot')} className="py-4 bg-zinc-900 text-red-400 border border-red-900/20 rounded-xl font-bold text-xs uppercase transition-colors active:bg-red-900/20">不熟 (重來)</button>
                          <button onClick={() => handleAction('known')} className="py-4 bg-zinc-900 text-emerald-400 border border-emerald-900/20 rounded-xl font-bold text-xs uppercase transition-colors active:bg-emerald-900/20">記住了 (進階)</button>
                          <button onClick={() => handleAction('mastered')} className="col-span-2 py-3 bg-white text-black rounded-xl font-black text-xs uppercase mt-1 hover:bg-zinc-200 transition-all">已經會了 (永久移出)</button>
                        </div>
                      </div>
                    ) : (
                      <button onClick={() => setShowDefinition(true)} className="w-full py-5 bg-zinc-800 hover:bg-zinc-700 rounded-2xl font-black text-sm uppercase tracking-[0.2em] transition-all">顯示內容</button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center h-[70vh] text-center p-10 animate-in fade-in duration-1000">
                  <div className="w-20 h-20 rounded-full bg-emerald-500/10 flex items-center justify-center mb-6">
                    <CheckCircle size={40} className="text-emerald-500" />
                  </div>
                  <h2 className="text-2xl font-black mb-3">今日進度達標</h2>
                  <p className="text-zinc-500 text-sm leading-relaxed">複習與新詞計畫已暫告一段落。<br/>讓大腦休息一下，明天見。</p>
                </div>
              )
            )}

            {view === 'list' && (
              <div className="p-4 space-y-4">
                <div className="flex justify-between items-end px-1">
                  <h2 className="text-2xl font-black">單字庫</h2>
                  <span className="text-xs font-bold text-zinc-500">{stats.total} 詞條</span>
                </div>
                <div className="relative sticky top-0 z-20">
                  <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-500" size={18} />
                  <input 
                    type="text" 
                    placeholder="搜尋單字或釋義..." 
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl py-4 pl-12 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/50 transition-all" 
                    value={searchTerm} 
                    onChange={(e) => { setSearchTerm(e.target.value); setDisplayLimit(100); }} 
                  />
                </div>
                <div className="space-y-2">
                  {words.filter(w => w.word.toLowerCase().includes(searchTerm.toLowerCase()) || w.definition.includes(searchTerm)).slice(0, displayLimit).map(w => (
                    <div key={w.id} className={`p-4 rounded-2xl border transition-all ${masteredIds.has(w.id) ? 'bg-emerald-950/10 border-emerald-900/20' : 'bg-zinc-900 border-zinc-800'}`}>
                      <div className="flex items-center justify-between mb-1">
                        <div className="flex items-center gap-2">
                          <p className={`text-lg font-bold ${masteredIds.has(w.id) ? 'text-zinc-600 line-through' : 'text-white'}`}>{w.word}</p>
                          <span className="text-[10px] bg-zinc-800 px-1.5 py-0.5 rounded text-zinc-500">LV{progress[w.id]?.stage || 0}</span>
                        </div>
                        <button onClick={() => {
                          setMasteredIds(prev => {
                            const n = new Set(prev);
                            if(n.has(w.id)) n.delete(w.id); else n.add(w.id);
                            return n;
                          });
                        }}>
                          {masteredIds.has(w.id) ? <CheckSquare className="text-emerald-500" /> : <Square className="text-zinc-700" />}
                        </button>
                      </div>
                      <p className="text-sm text-zinc-400 line-clamp-2 leading-snug">{w.definition}</p>
                    </div>
                  ))}
                  {displayLimit < words.length && (
                    <button onClick={() => setDisplayLimit(d => d + 100)} className="w-full py-4 text-zinc-500 text-xs font-bold flex items-center justify-center gap-2 hover:text-white transition-colors">
                      <ChevronDown size={16} /> 載入更多單字
                    </button>
                  )}
                </div>
              </div>
            )}

            {view === 'stats' && (
              <div className="p-6 space-y-6">
                <h2 className="text-2xl font-black">學習進度</h2>
                
                <div className="bg-gradient-to-br from-indigo-600 to-purple-700 p-6 rounded-[2rem] shadow-xl relative overflow-hidden">
                  <div className="relative z-10">
                    <p className="text-xs font-bold text-white/70 uppercase tracking-widest mb-1">已經掌握</p>
                    <div className="flex items-baseline gap-2">
                      <span className="text-5xl font-black text-white">{stats.mastered}</span>
                      <span className="text-white/50 text-sm">/ {stats.total}</span>
                    </div>
                    <div className="mt-4 w-full bg-black/20 h-2 rounded-full overflow-hidden">
                      <div className="bg-white h-full transition-all duration-1000" style={{ width: `${(stats.mastered / stats.total) * 100}%` }}></div>
                    </div>
                  </div>
                  <BarChart2 size={100} className="absolute -right-4 -bottom-4 text-white/10" />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="bg-zinc-900 p-5 rounded-3xl border border-zinc-800">
                    <p className="text-[10px] text-zinc-500 font-bold uppercase mb-1">正在學習</p>
                    <p className="text-2xl font-black text-indigo-400">{stats.learning}</p>
                  </div>
                  <div className="bg-zinc-900 p-5 rounded-3xl border border-zinc-800">
                    <p className="text-[10px] text-zinc-500 font-bold uppercase mb-1">剩餘新詞</p>
                    <p className="text-2xl font-black text-zinc-400">{stats.total - stats.learning - stats.mastered}</p>
                  </div>
                </div>

                <div className="bg-zinc-900 p-6 rounded-3xl border border-zinc-800">
                   <h3 className="text-sm font-bold mb-4 flex items-center gap-2">
                     <Filter size={14} className="text-indigo-400" /> 記憶階段分佈
                   </h3>
                   <div className="flex items-end justify-between h-32 px-2">
                      {stats.stageCounts.map((count, i) => (
                        <div key={i} className="flex flex-col items-center gap-2 w-full">
                          <div 
                            className="w-4 bg-indigo-500 rounded-t-sm transition-all duration-500" 
                            style={{ height: `${Math.max((count / Math.max(...stats.stageCounts, 1)) * 100, 2)}%`, opacity: 0.3 + (i * 0.1) }}
                          ></div>
                          <span className="text-[8px] font-bold text-zinc-600">S{i}</span>
                        </div>
                      ))}
                   </div>
                </div>
              </div>
            )}

            {view === 'settings' && (
              <div className="p-6 space-y-8">
                <h2 className="text-2xl font-black">設定</h2>
                
                <div className="space-y-6 bg-zinc-900 p-6 rounded-[2rem] border border-zinc-800">
                  <div className="space-y-4">
                    <div className="flex justify-between items-end">
                      <label className="text-xs font-black text-zinc-400 uppercase tracking-widest">每日目標</label>
                      <span className="text-3xl font-black text-indigo-400">{dailyTarget} <span className="text-xs text-zinc-600">words</span></span>
                    </div>
                    <input 
                      type="range" min="5" max="100" step="5" 
                      value={dailyTarget} 
                      onChange={(e) => setDailyTarget(parseInt(e.target.value))} 
                      className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-indigo-500" 
                    />
                    <p className="text-[10px] text-zinc-600 leading-relaxed italic">註：系統會優先安排「到期複習」的單字，若不足則從庫中抽取新詞填補至此限額。</p>
                  </div>
                </div>

                <button 
                  onClick={() => { if(window.confirm('這將永久刪除所有學習記錄與單字庫，確定嗎？')) { localStorage.clear(); window.location.reload(); } }} 
                  className="w-full p-5 bg-red-950/20 text-red-500 border border-red-900/30 rounded-2xl font-bold flex items-center justify-center gap-2 hover:bg-red-900/20 transition-all"
                >
                  <Trash2 size={18} /> 清除並重置所有數據
                </button>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Nav */}
      {isLoaded && (
        <nav className="fixed bottom-0 left-0 right-0 max-w-md mx-auto bg-black/80 backdrop-blur-xl border-t border-zinc-800 flex justify-around p-5 pb-8 z-40">
          <button onClick={() => setView('study')} className={view === 'study' ? 'text-indigo-500' : 'text-zinc-600 hover:text-zinc-400 transition-colors'}><Home size={26} /></button>
          <button onClick={() => setView('list')} className={view === 'list' ? 'text-indigo-500' : 'text-zinc-600 hover:text-zinc-400 transition-colors'}><Filter size={26} /></button>
          <button onClick={() => setView('stats')} className={view === 'stats' ? 'text-indigo-500' : 'text-zinc-600 hover:text-zinc-400 transition-colors'}><BarChart2 size={26} /></button>
          <button onClick={() => setView('settings')} className={view === 'settings' ? 'text-indigo-500' : 'text-zinc-600 hover:text-zinc-400 transition-colors'}><Settings size={26} /></button>
        </nav>
      )}

      <style dangerouslySetInnerHTML={{ __html: `
        .custom-scrollbar::-webkit-scrollbar { width: 0px; background: transparent; }
        .custom-scrollbar { scrollbar-width: none; -ms-overflow-style: none; }
        input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; height: 18px; width: 18px; border-radius: 50%; background: white; cursor: pointer; border: 4px solid #6366f1; }
      `}} />
    </div>
  );
};

export default App;