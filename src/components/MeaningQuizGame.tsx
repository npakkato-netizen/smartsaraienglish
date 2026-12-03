import React, { useState, useEffect, useMemo, useRef } from 'react';
import { PhonicsWord, PhonicsVowel } from '../types/phonics';
import { PHONICS_WORDS, ALL_VOWELS, VOWEL_INFO_MAP } from '../data/phonicsData';
import {
  SECONDARY_VOCABULARY,
  SecondaryVocabWord,
  SecondaryGrade,
  VOCAB_TOPICS,
  VocabTopic,
} from '../data/secondaryVocabData';
import {
  speakText,
  playCorrectSound,
  playIncorrectSound,
  playFanfareSound,
  unlockAudio,
} from '../utils/audioUtils';
import { StudentProfile } from '../types/student';
import { recordScore } from '../services/gasService';
import confetti from 'canvas-confetti';
import {
  HelpCircle,
  Volume2,
  Trophy,
  ArrowRight,
  RotateCcw,
  CheckCircle2,
  XCircle,
  Sparkles,
  BookOpen,
  GraduationCap,
  Flame,
  Check,
  RefreshCw,
  FileSpreadsheet,
  AlertCircle,
  ListRestart,
  ArrowLeftRight,
  Languages,
} from 'lucide-react';

export type MeaningQuizSource = 'phonics' | 'secondary';
export type MeaningQuizDirection = 'en-to-th' | 'th-to-en' | 'mixed';

interface UniversalQuizWord {
  id: string;
  word: string;
  meaningTh: string;
  phoneticIPA: string;
  phoneticTh?: string;
  sentence: string;
  sentenceTh: string;
  emoji?: string;
  pos?: string;
  categoryLabel?: string;
}

interface MeaningQuizGameProps {
  onAddStars: (amount: number) => void;
  speedRate: number;
  student: StudentProfile | null;
  onRequireLogin: () => void;
  initialSource?: MeaningQuizSource;
}

export const MeaningQuizGame: React.FC<MeaningQuizGameProps> = ({
  onAddStars,
  speedRate,
  student,
  onRequireLogin,
  initialSource = 'phonics',
}) => {
  // Setup & Filter states
  const [source, setSource] = useState<MeaningQuizSource>(initialSource);
  const [direction, setDirection] = useState<MeaningQuizDirection>('en-to-th');
  const [totalQuestions, setTotalQuestions] = useState<number>(10);

  // Phonics filters
  const [selectedVowel, setSelectedVowel] = useState<PhonicsVowel | 'all'>('all');

  // Secondary filters
  const [selectedGrade, setSelectedGrade] = useState<SecondaryGrade | 'all'>('all');
  const [selectedTopic, setSelectedTopic] = useState<VocabTopic | 'all'>('all');

  // Game execution states
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [score, setScore] = useState<number>(0);
  const [streak, setStreak] = useState<number>(0);
  const [maxStreak, setMaxStreak] = useState<number>(0);
  const [selectedOptionIndex, setSelectedOptionIndex] = useState<number | null>(null);
  const [isAnswered, setIsAnswered] = useState<boolean>(false);
  const [isComplete, setIsComplete] = useState<boolean>(false);
  const [mistakes, setMistakes] = useState<{ target: UniversalQuizWord; chosen: string }[]>([]);

  // Google Sheets sync state
  const [syncStatus, setSyncStatus] = useState<'idle' | 'saving' | 'synced' | 'local_only' | 'error'>('idle');
  const [syncMessage, setSyncMessage] = useState<string>('');

  // Active question pool normalization
  const wordPool = useMemo<UniversalQuizWord[]>(() => {
    if (source === 'phonics') {
      const filtered =
        selectedVowel === 'all'
          ? PHONICS_WORDS
          : PHONICS_WORDS.filter((w) => w.vowel === selectedVowel);

      return filtered.map((w) => ({
        id: w.id,
        word: w.word,
        meaningTh: w.meaningTh,
        phoneticIPA: w.phoneticIPA,
        phoneticTh: w.phoneticTh,
        sentence: w.sentence,
        sentenceTh: w.sentenceTh,
        emoji: w.emoji,
        pos: 'คำศัพท์โฟนิกส์',
        categoryLabel: w.vowelCategory === 'long' ? 'สระเสียงยาว' : w.vowelCategory === 'diphthong' ? 'สระประสม' : 'สระเสียงสั้น',
      }));
    } else {
      let filtered = SECONDARY_VOCABULARY;
      if (selectedGrade !== 'all') {
        filtered = filtered.filter((w) => w.grade === selectedGrade);
      }
      if (selectedTopic !== 'all') {
        filtered = filtered.filter((w) => w.topic === selectedTopic);
      }

      return filtered.map((w) => ({
        id: w.id,
        word: w.word,
        meaningTh: w.meaningTh,
        phoneticIPA: w.phoneticIPA,
        phoneticTh: w.phoneticTh,
        sentence: w.sentence,
        sentenceTh: w.sentenceTh,
        emoji: w.emoji,
        pos: w.pos,
        categoryLabel: `${w.grade} • ${w.topic}`,
      }));
    }
  }, [source, selectedVowel, selectedGrade, selectedTopic]);

  // Quiz questions generation for current round
  const [quizQuestions, setQuizQuestions] = useState<
    {
      target: UniversalQuizWord;
      options: string[];
      correctOptionIndex: number;
      isEnToTh: boolean;
    }[]
  >([]);

  // Function to initialize a new quiz set
  const startNewQuiz = () => {
    if (wordPool.length < 4) return;

    unlockAudio();
    const shuffledPool = [...wordPool].sort(() => 0.5 - Math.random());
    const count = Math.min(totalQuestions, shuffledPool.length);
    const selectedTargets = shuffledPool.slice(0, count);

    const questions = selectedTargets.map((target) => {
      // Determine direction for this question
      const isEnToTh =
        direction === 'mixed' ? Math.random() > 0.5 : direction === 'en-to-th';

      // Pick 3 distractors from the remaining pool
      const otherWords = wordPool.filter((w) => w.id !== target.id);
      const distractors = [...otherWords]
        .sort(() => 0.5 - Math.random())
        .slice(0, 3);

      const targetChoice = isEnToTh ? target.meaningTh : target.word;
      const distractorChoices = distractors.map((w) =>
        isEnToTh ? w.meaningTh : w.word
      );

      // Randomize choice positions
      const choices = [targetChoice, ...distractorChoices].sort(
        () => 0.5 - Math.random()
      );
      const correctIndex = choices.indexOf(targetChoice);

      return {
        target,
        options: choices,
        correctOptionIndex: correctIndex,
        isEnToTh,
      };
    });

    setQuizQuestions(questions);
    setCurrentIndex(0);
    setScore(0);
    setStreak(0);
    setMaxStreak(0);
    setSelectedOptionIndex(null);
    setIsAnswered(false);
    setIsComplete(false);
    setMistakes([]);
    setSyncStatus('idle');
    setSyncMessage('');
  };

  // Re-generate questions whenever filter parameters change
  useEffect(() => {
    startNewQuiz();
  }, [wordPool, totalQuestions, direction]);

  const currentQ = quizQuestions[currentIndex];

  // Auto-speak English word when moving to next question (if English is displayed)
  useEffect(() => {
    setSelectedOptionIndex(null);
    setIsAnswered(false);

    if (currentQ && currentQ.isEnToTh) {
      const timer = setTimeout(() => {
        speakText(currentQ.target.word, { rate: speedRate });
      }, 250);
      return () => clearTimeout(timer);
    }
  }, [currentIndex, currentQ]);

  const handleSelectOption = (index: number) => {
    if (isAnswered || !currentQ) return;
    unlockAudio();
    setSelectedOptionIndex(index);
    setIsAnswered(true);

    const isCorrect = index === currentQ.correctOptionIndex;

    if (isCorrect) {
      playCorrectSound();
      setScore((prev) => prev + 1);
      setStreak((prev) => {
        const next = prev + 1;
        if (next > maxStreak) setMaxStreak(next);
        return next;
      });
      onAddStars(2);

      // Play word audio on correct selection for reinforces learning
      speakText(currentQ.target.word, { rate: speedRate });
    } else {
      playIncorrectSound();
      setStreak(0);
      const chosenText = currentQ.options[index];
      setMistakes((prev) => [...prev, { target: currentQ.target, chosen: chosenText }]);
    }
  };

  const handleNextQuestion = () => {
    if (currentIndex + 1 < quizQuestions.length) {
      setCurrentIndex((prev) => prev + 1);
    } else {
      handleCompleteQuiz();
    }
  };

  const handleCompleteQuiz = () => {
    setIsComplete(true);
    playFanfareSound();

    const finalScore = score + (selectedOptionIndex === currentQ?.correctOptionIndex ? 1 : 0);
    const finalPercentage = Math.round((finalScore / quizQuestions.length) * 100);

    if (finalPercentage >= 70) {
      confetti({
        particleCount: 80,
        spread: 70,
        origin: { y: 0.6 },
      });
      onAddStars(5); // bonus stars for completing with good score
    }

    // Submit to Google Sheets if student profile exists
    if (student) {
      submitScoreToGas(student, finalScore);
    } else {
      setSyncStatus('local_only');
      setSyncMessage('บันทึกผลการทดสอบในเครื่องแล้ว (ลงชื่อเข้าเรียนเพื่อส่งคะแนนขึ้น Google Sheets)');
    }
  };

  const submitScoreToGas = async (stu: StudentProfile, finalScore: number) => {
    setSyncStatus('saving');
    const sourceLabel =
      source === 'phonics'
        ? `โฟนิกส์ ${selectedVowel === 'all' ? 'รวมทุกสระ' : `สระ ${selectedVowel.toUpperCase()}`}`
        : `คำศัพท์มัธยม ${selectedGrade === 'all' ? 'ม.1-6' : selectedGrade}${selectedTopic === 'all' ? '' : ` หมวด ${selectedTopic}`}`;

    const dirLabel =
      direction === 'en-to-th'
        ? 'อังกฤษ ➔ ไทย'
        : direction === 'th-to-en'
        ? 'ไทย ➔ อังกฤษ'
        : 'สลับคำถาม';

    const fullTestName = `แบบทดสอบความหมายคำศัพท์: ${sourceLabel} (${dirLabel})`;

    try {
      const res = await recordScore(stu, {
        gameId: 'meaning-quiz',
        gameName: fullTestName,
        testName: fullTestName,
        quizName: fullTestName,
        score: finalScore,
        totalScore: quizQuestions.length,
        starsEarned: finalScore >= Math.round(quizQuestions.length * 0.7) ? 5 : 2,
        details: `${finalScore}/${quizQuestions.length} ข้อ • ${sourceLabel} • ${dirLabel}`,
      });

      if (res.synced) {
        setSyncStatus('synced');
        setSyncMessage(`ส่งคะแนนของ ${stu.nickname} ไปยัง Google Sheets ของคุณครูเรียบร้อยแล้ว! ✨`);
      } else {
        setSyncStatus('local_only');
        setSyncMessage(res.error || 'บันทึกในเครื่องแล้ว ระบบจะซิงค์ให้อัตโนมัติเมื่อต่ออินเทอร์เน็ต');
      }
    } catch {
      setSyncStatus('local_only');
      setSyncMessage('บันทึกคะแนนในเครื่องแล้ว (รอซิงค์ข้อมูล)');
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Header Banner & Setting Bar */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 border-2 border-blue-200/80 shadow-sm">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-blue-700 font-bold uppercase tracking-wider mb-1">
              <span className="p-1 rounded-lg bg-blue-100 text-blue-800">
                <HelpCircle className="w-4 h-4" />
              </span>
              <span>แบบทดสอบความหมายของคำศัพท์ (Vocabulary Meaning Quiz)</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-bubble font-black text-slate-800">
              วัดความรู้ความหมายคำศัพท์ 🎯
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              ท้าทายความเข้าใจคำศัพท์ภาษาอังกฤษ แปลไทย และรูปประโยค พร้อมเฉลยละเอียด
            </p>
          </div>

          {/* Quick Source & Direction Mode Selectors */}
          <div className="flex flex-wrap items-center gap-2 self-stretch md:self-auto">
            {/* Source Toggle */}
            <div className="flex items-center p-1 bg-slate-100 rounded-2xl border border-slate-200 text-xs font-bold">
              <button
                type="button"
                onClick={() => setSource('phonics')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl transition cursor-pointer ${
                  source === 'phonics'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>คำศัพท์โฟนิกส์ (395 คำ)</span>
              </button>

              <button
                type="button"
                onClick={() => setSource('secondary')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl transition cursor-pointer ${
                  source === 'secondary'
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <GraduationCap className="w-3.5 h-3.5" />
                <span>คลังศัพท์ ม.1 - ม.6 (1,100+ คำ)</span>
              </button>
            </div>

            {/* Direction Toggle */}
            <div className="flex items-center p-1 bg-slate-100 rounded-2xl border border-slate-200 text-xs font-bold">
              <button
                type="button"
                onClick={() => setDirection('en-to-th')}
                className={`px-2.5 py-1.5 rounded-xl transition cursor-pointer ${
                  direction === 'en-to-th'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="โจทย์ภาษาอังกฤษ ให้เลือกความหมายภาษาไทย"
              >
                🇬🇧 ➔ 🇹🇭 แปลไทย
              </button>
              <button
                type="button"
                onClick={() => setDirection('th-to-en')}
                className={`px-2.5 py-1.5 rounded-xl transition cursor-pointer ${
                  direction === 'th-to-en'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="โจทย์ภาษาไทย ให้เลือกคำศัพท์ภาษาอังกฤษ"
              >
                🇹🇭 ➔ 🇬🇧 หาคำศัพท์
              </button>
              <button
                type="button"
                onClick={() => setDirection('mixed')}
                className={`px-2.5 py-1.5 rounded-xl transition cursor-pointer ${
                  direction === 'mixed'
                    ? 'bg-purple-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="สลับโจทย์ทั้งสองรูปแบบ"
              >
                <ArrowLeftRight className="w-3.5 h-3.5 inline mr-1" />
                สลับโหมด
              </button>
            </div>
          </div>
        </div>

        {/* Sub-Filters based on active source */}
        <div className="mt-4 pt-3.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
          {source === 'phonics' ? (
            <div className="flex items-center gap-1.5 overflow-x-auto py-1 max-w-full">
              <span className="text-slate-400 font-bold shrink-0">หมวดสระ:</span>
              <button
                type="button"
                onClick={() => setSelectedVowel('all')}
                className={`px-2.5 py-1 rounded-lg font-bold transition shrink-0 cursor-pointer ${
                  selectedVowel === 'all'
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                รวมทุกสระ ({PHONICS_WORDS.length} คำ)
              </button>
              {ALL_VOWELS.slice(0, 10).map((v) => {
                const info = VOWEL_INFO_MAP[v];
                return (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setSelectedVowel(v)}
                    className={`px-2 py-1 rounded-lg font-bold transition shrink-0 cursor-pointer ${
                      selectedVowel === v
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {info ? info.letter : v}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <span className="text-slate-400 font-bold">ระดับชั้น:</span>
                {(['all', 'ม.1', 'ม.2', 'ม.3', 'ม.4', 'ม.5', 'ม.6'] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setSelectedGrade(g)}
                    className={`px-2 py-0.5 rounded-lg font-bold transition cursor-pointer ${
                      selectedGrade === g
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {g === 'all' ? 'ทุกชั้น (ม.1-6)' : g}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5 ml-0 sm:ml-2">
                <span className="text-slate-400 font-bold">หัวข้อ:</span>
                <select
                  value={selectedTopic}
                  onChange={(e) => setSelectedTopic(e.target.value as VocabTopic | 'all')}
                  className="bg-slate-100 border border-slate-200 rounded-lg px-2 py-0.5 text-xs text-slate-700 font-bold focus:outline-blue-500"
                >
                  <option value="all">ทุกหัวข้อเนื้อหา</option>
                  {VOCAB_TOPICS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* Question count selector */}
          <div className="flex items-center gap-2 self-end sm:self-auto">
            <span className="text-slate-400 font-bold">จำนวนข้อ:</span>
            {[5, 10, 20].map((num) => (
              <button
                key={num}
                type="button"
                onClick={() => setTotalQuestions(num)}
                className={`px-2 py-0.5 rounded-lg font-bold transition cursor-pointer ${
                  totalQuestions === num
                    ? 'bg-slate-800 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {num} ข้อ
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* QUIZ COMPLETION SCREEN */}
      {isComplete ? (
        <div className="bg-white rounded-3xl p-6 sm:p-10 border-2 border-emerald-200 shadow-lg text-center space-y-6 animate-fadeIn">
          <div className="w-20 h-20 mx-auto rounded-3xl bg-emerald-100 flex items-center justify-center text-4xl shadow-inner">
            {score / quizQuestions.length >= 0.8 ? '🏆' : score / quizQuestions.length >= 0.5 ? '⭐' : '💪'}
          </div>

          <div>
            <h3 className="text-2xl sm:text-3xl font-bubble font-black text-slate-800">
              {score / quizQuestions.length >= 0.8
                ? 'ยอดเยี่ยมมาก! เชี่ยวชาญความหมายศัพท์ 🌟'
                : score / quizQuestions.length >= 0.5
                ? 'เก่งมาก! ทำคะแนนได้ดี 👏'
                : 'พยายามต่อไปนะ! ฝึกฝนบ่อยๆ จะเก่งขึ้นแน่นอน 💖'}
            </h3>
            <p className="text-sm text-slate-500 mt-1">
              ทำแบบทดสอบเสร็จสมบูรณ์เรียบร้อยแล้ว
            </p>
          </div>

          {/* Score overview cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 max-w-xl mx-auto">
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3">
              <div className="text-xs text-slate-400 font-bold">คะแนนที่ได้</div>
              <div className="text-2xl font-bubble font-black text-slate-800 mt-0.5">
                {score} / {quizQuestions.length}
              </div>
            </div>

            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3">
              <div className="text-xs text-emerald-600 font-bold">ความแม่นยำ</div>
              <div className="text-2xl font-bubble font-black text-emerald-600 mt-0.5">
                {Math.round((score / quizQuestions.length) * 100)}%
              </div>
            </div>

            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3">
              <div className="text-xs text-amber-600 font-bold">คอมโบสูงสุด</div>
              <div className="text-2xl font-bubble font-black text-amber-600 mt-0.5 flex items-center justify-center gap-1">
                <Flame className="w-5 h-5 fill-amber-500 text-amber-500" />
                <span>{maxStreak}</span>
              </div>
            </div>

            <div className="bg-purple-50 border border-purple-200 rounded-2xl p-3">
              <div className="text-xs text-purple-600 font-bold">ดาวที่ได้รับ</div>
              <div className="text-2xl font-bubble font-black text-purple-600 mt-0.5 flex items-center justify-center gap-1">
                <Sparkles className="w-5 h-5 text-purple-500" />
                <span>{score * 2 + (score / quizQuestions.length >= 0.8 ? 5 : 2)}</span>
              </div>
            </div>
          </div>

          {/* Sync status card */}
          <div className="max-w-md mx-auto">
            {syncStatus === 'synced' ? (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs text-emerald-800 flex items-center justify-center gap-2 font-bold">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{syncMessage}</span>
              </div>
            ) : syncStatus === 'saving' ? (
              <div className="p-3 bg-blue-50 border border-blue-200 rounded-2xl text-xs text-blue-800 flex items-center justify-center gap-2 font-bold animate-pulse">
                <RefreshCw className="w-4 h-4 text-blue-600 animate-spin shrink-0" />
                <span>กำลังส่งผลคะแนนไปยัง Google Sheets ของคุณครู...</span>
              </div>
            ) : !student ? (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-800 flex flex-col sm:flex-row items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>ยังไม่ได้ลงชื่อเข้าเรียน คะแนนยังไม่ถูกบันทึกขึ้น Sheets</span>
                </div>
                <button
                  type="button"
                  onClick={onRequireLogin}
                  className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold cursor-pointer transition shrink-0"
                >
                  ลงชื่อเข้าเรียน
                </button>
              </div>
            ) : (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl text-xs text-slate-600 flex items-center justify-center gap-2">
                <span>{syncMessage}</span>
              </div>
            )}
          </div>

          {/* Review Mistakes Section */}
          {mistakes.length > 0 && (
            <div className="max-w-2xl mx-auto text-left pt-4 border-t border-slate-100">
              <h4 className="font-bubble font-black text-slate-800 text-base flex items-center gap-2 mb-3">
                <ListRestart className="w-5 h-5 text-rose-500" />
                <span>ทบทวนคำศัพท์ที่ตอบผิด ({mistakes.length} คำ)</span>
              </h4>

              <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                {mistakes.map(({ target, chosen }, idx) => (
                  <div
                    key={`${target.id}-${idx}`}
                    className="p-3 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-800 text-sm">
                          {target.word}
                        </span>
                        {target.phoneticIPA && (
                          <span className="text-slate-400 font-mono text-[11px]">
                            {target.phoneticIPA}
                          </span>
                        )}
                        <span className="text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-md font-bold">
                          = {target.meaningTh}
                        </span>
                      </div>
                      <div className="text-slate-500">
                        ตัวเลือกที่คุณตอบ: <span className="text-rose-600 line-through font-semibold">{chosen}</span>
                      </div>
                      <div className="text-[11px] text-slate-400 italic">
                        "{target.sentence}" ({target.sentenceTh})
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => speakText(target.word, { rate: speedRate })}
                      className="p-2 rounded-xl bg-white border border-slate-200 text-blue-600 hover:bg-blue-50 transition cursor-pointer shrink-0 shadow-2xs"
                      title="ฟังเสียงอ่าน"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Action buttons */}
          <div className="flex flex-wrap items-center justify-center gap-3 pt-4">
            <button
              type="button"
              onClick={startNewQuiz}
              className="flex items-center gap-2 px-6 py-3 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-black font-bubble text-base shadow-md hover:shadow-lg transition cursor-pointer active:scale-95"
            >
              <RotateCcw className="w-5 h-5" />
              <span>เริ่มทำชุดใหม่ ({totalQuestions} ข้อ)</span>
            </button>
          </div>
        </div>
      ) : currentQ ? (
        /* ACTIVE QUESTION CARD */
        <div className="bg-white rounded-3xl p-6 sm:p-8 border-2 border-slate-200/90 shadow-sm space-y-6">
          {/* Progress Header & Streak Indicator */}
          <div className="flex items-center justify-between gap-4 text-xs font-bold text-slate-500">
            <div className="flex items-center gap-2">
              <span className="px-3 py-1 rounded-full bg-blue-100 text-blue-800 font-black">
                ข้อที่ {currentIndex + 1} / {quizQuestions.length}
              </span>
              <span className="hidden sm:inline text-slate-400">•</span>
              <span className="hidden sm:inline text-slate-500 font-medium">
                {currentQ.target.categoryLabel}
              </span>
            </div>

            <div className="flex items-center gap-3">
              {streak > 1 && (
                <div className="flex items-center gap-1 text-amber-600 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-full animate-bounce">
                  <Flame className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                  <span>{streak} คอมโบ!</span>
                </div>
              )}

              <div className="flex items-center gap-1 text-emerald-700 font-bold bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span>คะแนน: {score}</span>
              </div>
            </div>
          </div>

          {/* Visual Progress Bar */}
          <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
            <div
              className="bg-gradient-to-r from-blue-500 to-indigo-500 h-full transition-all duration-300"
              style={{
                width: `${((currentIndex + 1) / quizQuestions.length) * 100}%`,
              }}
            />
          </div>

          {/* Main Question Display Box */}
          <div className="bg-gradient-to-br from-blue-50 via-slate-50 to-indigo-50 border-2 border-blue-200/70 rounded-3xl p-6 sm:p-8 text-center space-y-3 relative overflow-hidden">
            <div className="text-xs font-extrabold text-blue-700 tracking-wider uppercase">
              {currentQ.isEnToTh
                ? 'คำถาม: คำศัพท์นี้แปลว่าอะไรในภาษาไทย?'
                : 'คำถาม: ความหมายนี้ตรงกับคำศัพท์ภาษาอังกฤษคำใด?'}
            </div>

            {currentQ.isEnToTh ? (
              /* English Target Word Display */
              <div className="space-y-2">
                <div className="flex items-center justify-center gap-3 flex-wrap">
                  <span className="text-3xl sm:text-5xl font-black font-bubble text-slate-900 tracking-wide">
                    {currentQ.target.word}
                  </span>
                  <button
                    type="button"
                    onClick={() => speakText(currentQ.target.word, { rate: speedRate })}
                    className="p-3 rounded-2xl bg-white text-blue-600 hover:bg-blue-600 hover:text-white border border-blue-200 shadow-sm transition active:scale-95 cursor-pointer"
                    title="คลิกเพื่อฟังเสียงคำศัพท์มาตรฐาน"
                  >
                    <Volume2 className="w-6 h-6" />
                  </button>
                </div>

                <div className="flex items-center justify-center gap-2 text-xs text-slate-500 font-medium">
                  {currentQ.target.phoneticIPA && (
                    <span className="font-mono bg-white/80 px-2 py-0.5 rounded-md border border-slate-200">
                      {currentQ.target.phoneticIPA}
                    </span>
                  )}
                  {currentQ.target.pos && (
                    <span className="italic text-slate-600 font-semibold">
                      ({currentQ.target.pos})
                    </span>
                  )}
                </div>

                {/* Example sentence with masked blank */}
                {currentQ.target.sentence && (
                  <div className="pt-2 max-w-xl mx-auto text-xs sm:text-sm text-slate-600 bg-white/60 p-2.5 rounded-xl border border-blue-100">
                    <span className="text-slate-400 font-bold mr-1">บริบทในประโยค:</span>
                    <span>
                      {currentQ.target.sentence.replace(
                        new RegExp(`\\b${currentQ.target.word}\\b`, 'gi'),
                        '_______'
                      )}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              /* Thai Meaning Target Display */
              <div className="space-y-2">
                <div className="text-2xl sm:text-4xl font-black text-slate-900 font-thai">
                  "{currentQ.target.meaningTh}"
                </div>

                <div className="flex items-center justify-center gap-2 text-xs text-slate-500">
                  {currentQ.target.pos && (
                    <span className="italic text-slate-600 font-semibold bg-white/80 px-2 py-0.5 rounded-md border border-slate-200">
                      ชนิดคำ: {currentQ.target.pos}
                    </span>
                  )}
                  {currentQ.target.categoryLabel && (
                    <span className="text-slate-400">
                      ({currentQ.target.categoryLabel})
                    </span>
                  )}
                </div>

                {/* Example sentence in Thai context */}
                {currentQ.target.sentenceTh && (
                  <div className="pt-2 max-w-xl mx-auto text-xs sm:text-sm text-slate-600 bg-white/60 p-2.5 rounded-xl border border-blue-100">
                    <span className="text-slate-400 font-bold mr-1">บริบทภาษาไทย:</span>
                    <span>"{currentQ.target.sentenceTh}"</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 4 Choices Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {currentQ.options.map((option, idx) => {
              const isSelected = selectedOptionIndex === idx;
              const isCorrectAnswer = idx === currentQ.correctOptionIndex;

              let buttonStyle =
                'bg-white hover:bg-slate-50 border-2 border-slate-200 text-slate-800 hover:border-blue-400';

              if (isAnswered) {
                if (isCorrectAnswer) {
                  buttonStyle =
                    'bg-emerald-50 border-2 border-emerald-500 text-emerald-950 font-black shadow-sm ring-2 ring-emerald-300';
                } else if (isSelected) {
                  buttonStyle =
                    'bg-rose-50 border-2 border-rose-400 text-rose-950 font-bold';
                } else {
                  buttonStyle = 'bg-slate-50 border-2 border-slate-200 text-slate-400 opacity-60';
                }
              }

              return (
                <button
                  key={`${option}-${idx}`}
                  type="button"
                  onClick={() => handleSelectOption(idx)}
                  disabled={isAnswered}
                  className={`p-4 rounded-2xl text-left transition-all duration-200 flex items-center justify-between gap-3 cursor-pointer disabled:cursor-default ${buttonStyle}`}
                >
                  <div className="flex items-center gap-3">
                    <span className="w-7 h-7 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center font-bold text-xs text-slate-600 shrink-0">
                      {String.fromCharCode(65 + idx)}
                    </span>
                    <span className="text-base sm:text-lg font-bold">
                      {option}
                    </span>
                  </div>

                  {isAnswered && (
                    <div>
                      {isCorrectAnswer ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                      ) : isSelected ? (
                        <XCircle className="w-5 h-5 text-rose-500 shrink-0" />
                      ) : null}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* Educational Reveal & Next Button */}
          {isAnswered && (
            <div className="bg-slate-50 border border-slate-200 rounded-3xl p-5 space-y-4 animate-fadeIn">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-emerald-700 font-black text-sm">
                      {selectedOptionIndex === currentQ.correctOptionIndex
                        ? '✅ ถูกต้องยอดเยี่ยม!'
                        : '❌ คำตอบที่ถูกต้องคือ:'}
                    </span>
                    <span className="text-base font-bold text-slate-900">
                      {currentQ.target.word} = {currentQ.target.meaningTh}
                    </span>
                  </div>

                  {currentQ.target.sentence && (
                    <div className="text-xs text-slate-600">
                      <span className="font-semibold text-slate-700">ประโยค: </span>
                      <span>{currentQ.target.sentence}</span>
                      <span className="text-slate-400 ml-1">({currentQ.target.sentenceTh})</span>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleNextQuestion}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-sm shadow-md transition cursor-pointer active:scale-95 self-end sm:self-auto"
                >
                  <span>
                    {currentIndex + 1 < quizQuestions.length ? 'ข้อถัดไป' : 'ดูผลคะแนนสรุป'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white rounded-3xl p-8 text-center text-slate-400 border border-slate-200">
          กำลังเตรียมข้อสอบ...
        </div>
      )}
    </div>
  );
};
