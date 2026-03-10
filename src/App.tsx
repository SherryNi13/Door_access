/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import Webcam from 'react-webcam';
import { Hands, HAND_CONNECTIONS, Results } from '@mediapipe/hands';
import { drawConnectors, drawLandmarks } from '@mediapipe/drawing_utils';
import { motion, AnimatePresence } from 'motion/react';
import { Lock, Unlock, Camera, RefreshCcw, CheckCircle2, XCircle, Delete, Trash2, ShieldCheck } from 'lucide-react';

const TARGET_CODE = [1, 5, 0, 2, 3];
const DETECTION_TIME_MS = 5000; // 5 seconds hold
const COOLDOWN_FRAMES = 60; // Cooldown after detection

export default function App() {
  const webcamRef = useRef<Webcam>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [currentNumber, setCurrentNumber] = useState<number | null>(null);
  const [detectedSequence, setDetectedSequence] = useState<number[]>([]);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [status, setStatus] = useState<'idle' | 'detecting' | 'success' | 'error'>('idle');
  const [lastDetectedNum, setLastDetectedNum] = useState<number | null>(null);
  const [detectionStartTime, setDetectionStartTime] = useState<number | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [holdingProgress, setHoldingProgress] = useState(0);

  // Refs for stable state in callbacks
  const gestureBufferRef = useRef<(number | null)[]>([]);
  const BUFFER_SIZE = 10; // Number of frames to smooth over
  const detectedSequenceRef = useRef(detectedSequence);
  const isUnlockedRef = useRef(isUnlocked);
  const cooldownRef = useRef(cooldown);
  const detectionStartTimeRef = useRef(detectionStartTime);
  const lastDetectedNumRef = useRef(lastDetectedNum);

  useEffect(() => {
    detectedSequenceRef.current = detectedSequence;
    isUnlockedRef.current = isUnlocked;
    cooldownRef.current = cooldown;
    detectionStartTimeRef.current = detectionStartTime;
    lastDetectedNumRef.current = lastDetectedNum;
  }, [detectedSequence, isUnlocked, cooldown, detectionStartTime, lastDetectedNum]);

  const getDist = (p1: any, p2: any) => {
    return Math.sqrt(Math.pow(p1.x - p2.x, 2) + Math.pow(p1.y - p2.y, 2));
  };

  const recognizeGesture = (landmarks: any[]) => {
    const thumbTip = landmarks[4];
    const indexTip = landmarks[8];
    const middleTip = landmarks[12];
    const ringTip = landmarks[16];
    const pinkyTip = landmarks[20];

    // Check which fingers are "up" (tip is higher than the joint below it)
    const indexUp = landmarks[8].y < landmarks[6].y;
    const middleUp = landmarks[12].y < landmarks[10].y;
    const ringUp = landmarks[16].y < landmarks[14].y;
    const pinkyUp = landmarks[20].y < landmarks[18].y;
    const thumbUp = getDist(thumbTip, landmarks[2]) > getDist(landmarks[3], landmarks[2]) * 1.2;

    // Distances to thumb for 6, 7, 8, 9
    const distIndex = getDist(thumbTip, indexTip);
    const distMiddle = getDist(thumbTip, middleTip);
    const distRing = getDist(thumbTip, ringTip);
    const distPinky = getDist(thumbTip, pinkyTip);

    const touchThreshold = 0.12; // Increased for better reliability

    // 0: All fingers touching thumb (O shape) OR all fingers down (fist)
    const allFingersDown = !indexUp && !middleUp && !ringUp && !pinkyUp && !thumbUp;
    const oShape = distIndex < touchThreshold && distMiddle < touchThreshold && distRing < touchThreshold && distPinky < touchThreshold;
    if (oShape || allFingersDown) {
      return 0;
    }

    // 9: Index touches thumb, others up
    if (distIndex < touchThreshold && middleUp && ringUp && pinkyUp) return 9;
    
    // 8: Middle touches thumb, others up
    if (distMiddle < touchThreshold && indexUp && ringUp && pinkyUp) return 8;

    // 7: Ring touches thumb, others up
    if (distRing < touchThreshold && indexUp && middleUp && pinkyUp) return 7;

    // 6: Pinky touches thumb, others up
    if (distPinky < touchThreshold && indexUp && middleUp && ringUp) return 6;

    // 1-5: Counting fingers
    if (indexUp && middleUp && ringUp && pinkyUp && thumbUp) return 5;
    if (indexUp && middleUp && ringUp && pinkyUp && !thumbUp) return 4;
    if (indexUp && middleUp && ringUp && !pinkyUp) return 3;
    if (indexUp && middleUp && !ringUp && !pinkyUp) return 2;
    if (indexUp && !middleUp && !ringUp && !pinkyUp) return 1;

    return null;
  };

  const [hint, setHint] = useState<string | null>(null);

  const handleNewNumber = useCallback((num: number) => {
    const currentSequence = detectedSequenceRef.current;
    if (currentSequence.length >= 5) return;
    
    const newSequence = [...currentSequence, num];
    setDetectedSequence(newSequence);
    setStatus('detecting');

    if (newSequence.length === 5) {
      // Auto-confirm after 5 digits
      setTimeout(() => {
        const isCorrect = newSequence.every((val, index) => val === TARGET_CODE[index]);
        if (isCorrect) {
          setIsUnlocked(true);
          setStatus('success');
        } else {
          setStatus('error');
          setTimeout(() => {
            setDetectedSequence([]);
            setStatus('idle');
          }, 2000);
        }
      }, 500);
    }
  }, []);

  const processDetectedNumber = useCallback((rawNum: number | null) => {
    // Smoothing logic
    gestureBufferRef.current.push(rawNum);
    if (gestureBufferRef.current.length > BUFFER_SIZE) {
      gestureBufferRef.current.shift();
    }

    // Find the most frequent gesture in the buffer
    const counts: Record<string, number> = {};
    gestureBufferRef.current.forEach(g => {
      const key = g === null ? 'null' : g.toString();
      counts[key] = (counts[key] || 0) + 1;
    });

    let maxCount = 0;
    let smoothedNum: number | null = null;
    Object.entries(counts).forEach(([key, count]) => {
      if (count > maxCount) {
        maxCount = count;
        smoothedNum = key === 'null' ? null : parseInt(key);
      }
    });

    // Only update if the most frequent gesture appears in at least 60% of the buffer
    const num = maxCount >= BUFFER_SIZE * 0.6 ? smoothedNum : lastDetectedNumRef.current;

    if (isUnlockedRef.current) return;
    
    if (cooldownRef.current > 0) {
      setCooldown(prev => prev - 1);
      setCurrentNumber(null);
      setDetectionStartTime(null);
      setHoldingProgress(0);
      return;
    }

    setCurrentNumber(num);

    if (num !== null && num === lastDetectedNumRef.current) {
      if (detectionStartTimeRef.current === null) {
        setDetectionStartTime(Date.now());
        setHoldingProgress(0);
      } else {
        const elapsed = Date.now() - detectionStartTimeRef.current;
        setHoldingProgress(Math.min(100, (elapsed / DETECTION_TIME_MS) * 100));
        
        if (elapsed >= DETECTION_TIME_MS) {
          handleNewNumber(num);
          setDetectionStartTime(null);
          setLastDetectedNum(null);
          setCooldown(COOLDOWN_FRAMES);
          setHoldingProgress(0);
          gestureBufferRef.current = []; // Clear buffer after successful detection
        }
      }
    } else {
      setLastDetectedNum(num);
      setDetectionStartTime(num !== null ? Date.now() : null);
      setHoldingProgress(0);
    }
  }, [handleNewNumber]);

  const onResults = useCallback((results: Results) => {
    if (!canvasRef.current || !webcamRef.current?.video) return;

    const canvasCtx = canvasRef.current.getContext('2d');
    if (!canvasCtx) return;

    canvasCtx.save();
    canvasCtx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    
    if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
      for (const landmarks of results.multiHandLandmarks) {
        drawConnectors(canvasCtx, landmarks, HAND_CONNECTIONS, { color: '#00FF00', lineWidth: 5 });
        drawLandmarks(canvasCtx, landmarks, { color: '#FF0000', lineWidth: 2 });

        const num = recognizeGesture(landmarks);
        processDetectedNumber(num);
      }
    } else {
      setCurrentNumber(null);
      setDetectionStartTime(null);
    }
    canvasCtx.restore();
  }, [processDetectedNumber]);

  useEffect(() => {
    const hands = new Hands({
      locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
    });

    hands.setOptions({
      maxNumHands: 1,
      modelComplexity: 1,
      minDetectionConfidence: 0.7,
      minTrackingConfidence: 0.7,
    });

    hands.onResults(onResults);

    let isRunning = true;
    const processVideo = async () => {
      if (!isRunning) return;
      
      if (webcamRef.current?.video && webcamRef.current.video.readyState === 4) {
        try {
          await hands.send({ image: webcamRef.current.video });
        } catch (e) {
          console.error("MediaPipe Error:", e);
        }
      }
      
      if (isRunning) {
        requestAnimationFrame(processVideo);
      }
    };

    processVideo();

    return () => {
      isRunning = false;
      try {
        hands.close();
      } catch (e) {
        console.error("Error closing hands:", e);
      }
    };
  }, [onResults]);

  const deleteLast = () => {
    setDetectedSequence(prev => prev.slice(0, -1));
    setStatus('idle');
  };

  const clearAll = () => {
    setDetectedSequence([]);
    setIsUnlocked(false);
    setStatus('idle');
  };

  const confirmCode = () => {
    if (detectedSequence.length !== TARGET_CODE.length) {
      setStatus('error');
      setTimeout(() => setStatus('idle'), 2000);
      return;
    }

    const isCorrect = detectedSequence.every((val, index) => val === TARGET_CODE[index]);
    if (isCorrect) {
      setIsUnlocked(true);
      setStatus('success');
    } else {
      setStatus('error');
      setTimeout(() => {
        setDetectedSequence([]);
        setStatus('idle');
      }, 2000);
    }
  };

  const resetGame = () => {
    clearAll();
    setDetectionStartTime(null);
    setCooldown(0);
    setCurrentNumber(null);
  };

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white font-mono flex flex-col items-center justify-center p-4 overflow-hidden">
      <div className="absolute inset-0 opacity-10 pointer-events-none" 
           style={{ backgroundImage: 'radial-gradient(#00ff00 1px, transparent 1px)', backgroundSize: '30px 30px' }}></div>

      <div className="relative w-full max-w-5xl z-10 flex flex-col gap-6">
        <div className="flex flex-col items-center text-center gap-2">
          <motion.div 
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex items-center gap-3 text-[#00ff00] mb-2"
          >
            <Lock className="w-6 h-6" />
            <span className="text-sm tracking-[0.3em] uppercase font-bold">Security System v3.0</span>
          </motion.div>
          
          <h1 className="text-4xl md:text-6xl font-black tracking-tighter uppercase italic">
            Input the door code
          </h1>
          
          <p className="text-zinc-500 text-sm max-w-md">
            Use hand gestures (0-9) to input the sequence. Use the controls to manage your entry.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4 flex flex-col gap-4 order-2 lg:order-1">
            <div className="bg-zinc-900/80 border border-zinc-800 p-6 rounded-2xl backdrop-blur-md shadow-xl">
              <h2 className="text-xs text-zinc-500 uppercase tracking-widest mb-4 flex justify-between items-center">
                <span>Current Entry</span>
                <span className="text-[#00ff00]">{detectedSequence.length}/5</span>
              </h2>
              <div className="flex flex-wrap gap-2 justify-center min-h-[60px] items-center bg-black/40 p-4 rounded-xl border border-zinc-800/50">
                {detectedSequence.length === 0 && <span className="text-zinc-700 italic text-sm">Waiting for input...</span>}
                {detectedSequence.map((num, i) => (
                  <motion.div
                    key={i}
                    initial={{ scale: 0, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    className="w-10 h-12 bg-[#00ff00]/10 border border-[#00ff00]/30 rounded-lg flex items-center justify-center text-xl font-bold text-[#00ff00]"
                  >
                    {num}
                  </motion.div>
                ))}
              </div>
            </div>

              <div className="grid grid-cols-2 gap-3">
                <button 
                  onClick={deleteLast}
                  disabled={detectedSequence.length === 0 || isUnlocked}
                  className="flex items-center justify-center gap-2 py-4 px-4 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30 disabled:cursor-not-allowed transition-all rounded-xl text-xs font-bold uppercase tracking-widest border border-zinc-700"
                >
                  <Delete className="w-4 h-4" />
                  Delete
                </button>
                <button 
                  onClick={clearAll}
                  disabled={detectedSequence.length === 0 || isUnlocked}
                  className="flex items-center justify-center gap-2 py-4 px-4 bg-red-900/20 hover:bg-red-900/40 text-red-500 disabled:opacity-30 disabled:cursor-not-allowed transition-all rounded-xl text-xs font-bold uppercase tracking-widest border border-red-900/30"
                >
                  <Trash2 className="w-4 h-4" />
                  Clear
                </button>
                <button 
                  onClick={() => {
                    const nextDigit = TARGET_CODE[detectedSequence.length];
                    if (nextDigit !== undefined) {
                      setHint(`Next digit: ${nextDigit}`);
                      setTimeout(() => setHint(null), 3000);
                    }
                  }}
                  disabled={isUnlocked || detectedSequence.length >= 5}
                  className="col-span-2 flex items-center justify-center gap-2 py-3 px-4 bg-yellow-500/10 hover:bg-yellow-500/20 text-yellow-500 disabled:opacity-30 disabled:cursor-not-allowed transition-all rounded-xl text-[10px] font-bold uppercase tracking-widest border border-yellow-500/30"
                >
                  <RefreshCcw className="w-3 h-3" />
                  {hint || "Request Decryption Hint"}
                </button>
                <button 
                  onClick={confirmCode}
                  disabled={detectedSequence.length === 0 || isUnlocked}
                  className="col-span-2 flex items-center justify-center gap-3 py-5 px-6 bg-[#00ff00] hover:bg-[#00cc00] text-black disabled:opacity-30 disabled:cursor-not-allowed transition-all rounded-xl text-sm font-black uppercase tracking-[0.2em] shadow-lg shadow-green-500/20"
                >
                  <ShieldCheck className="w-5 h-5" />
                  Confirm Entry
                </button>
              </div>

            <div className="bg-zinc-900/50 border border-zinc-800 p-6 rounded-2xl backdrop-blur-sm flex flex-col gap-4">
              <h2 className="text-xs text-zinc-500 uppercase tracking-widest">System Status</h2>
              <div className="flex items-center gap-3">
                <div className={`w-3 h-3 rounded-full animate-pulse ${isUnlocked ? 'bg-green-500' : status === 'error' ? 'bg-red-500' : 'bg-yellow-500'}`}></div>
                <span className="text-sm font-bold tracking-tight">
                  {isUnlocked ? 'ACCESS GRANTED' : status === 'error' ? 'WRONG CODE' : 'MONITORING GESTURES...'}
                </span>
              </div>
              
              <AnimatePresence mode="wait">
                {status === 'error' && (
                  <motion.div 
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0 }}
                    className="flex items-center gap-2 text-red-500 text-[10px] font-bold uppercase"
                  >
                    <XCircle className="w-3 h-3" />
                    <span>Wrong Code - Try Again</span>
                  </motion.div>
                )}
                {status === 'success' && (
                  <motion.div 
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    className="flex items-center gap-2 text-green-500 text-[10px] font-bold uppercase"
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    <span>Biometric Match Confirmed</span>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          <div className="lg:col-span-8 relative order-1 lg:order-2">
            <div className="relative aspect-video bg-zinc-900 rounded-3xl overflow-hidden border-4 border-zinc-800 shadow-2xl shadow-green-500/10">
              <Webcam
                {...({
                  ref: webcamRef,
                  mirrored: true,
                  audio: false,
                  screenshotFormat: "image/jpeg",
                  videoConstraints: {
                    width: 1280,
                    height: 720,
                    facingMode: "user"
                  },
                  className: "absolute inset-0 w-full h-full object-cover grayscale brightness-75 contrast-125"
                } as any)}
              />
              <canvas
                ref={canvasRef}
                className="absolute inset-0 w-full h-full pointer-events-none"
                width={1280}
                height={720}
              />

              <div className="absolute inset-0 pointer-events-none border-[20px] border-transparent border-t-zinc-800/20 border-b-zinc-800/20"></div>
              
              <div className="absolute top-4 left-4 w-8 h-8 border-t-2 border-l-2 border-[#00ff00]"></div>
              <div className="absolute top-4 right-4 w-8 h-8 border-t-2 border-r-2 border-[#00ff00]"></div>
              <div className="absolute bottom-4 left-4 w-8 h-8 border-b-2 border-l-2 border-[#00ff00]"></div>
              <div className="absolute bottom-4 right-4 w-8 h-8 border-b-2 border-r-2 border-[#00ff00]"></div>

              {/* Countdown Overlay */}
              <AnimatePresence>
                {currentNumber !== null && detectionStartTime !== null && (
                  <motion.div 
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.8 }}
                    className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none"
                  >
                    <div className="bg-black/60 backdrop-blur-sm p-8 rounded-full border-4 border-[#00ff00] flex flex-col items-center justify-center min-w-[200px] min-h-[200px]">
                      <span className="text-sm text-[#00ff00] font-bold uppercase tracking-[0.3em] mb-2">Holding</span>
                      <span className="text-8xl font-black text-[#00ff00] leading-none">{currentNumber}</span>
                      <div className="mt-4 flex flex-col items-center">
                        <span className="text-2xl font-bold text-white">
                          {(Math.max(0, (DETECTION_TIME_MS - (Date.now() - detectionStartTime)) / 1000)).toFixed(1)}s
                        </span>
                        <div className="w-32 h-1 bg-zinc-800 rounded-full mt-2 overflow-hidden">
                          <motion.div 
                            className="h-full bg-[#00ff00]"
                            style={{ width: `${holdingProgress}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="absolute bottom-8 right-8 flex flex-col items-end gap-2">
                <div className="text-[10px] text-[#00ff00] uppercase tracking-[0.2em] font-bold">Live Sensor</div>
                <div className="bg-black/80 border border-[#00ff00]/50 px-6 py-2 rounded-lg flex items-center gap-4">
                  <div className="flex flex-col items-center">
                    <span className="text-[8px] text-zinc-500 uppercase mb-1">Detected</span>
                    <span className="text-4xl font-black text-[#00ff00]">
                      {currentNumber !== null ? currentNumber : '-'}
                    </span>
                  </div>
                  <div className="w-1 h-12 bg-zinc-800 rounded-full overflow-hidden flex flex-col justify-end">
                    <motion.div 
                      className="w-full bg-[#00ff00]"
                      animate={{ 
                        height: detectionStartTime !== null 
                          ? `${Math.min(100, ((Date.now() - detectionStartTime) / DETECTION_TIME_MS) * 100)}%` 
                          : '0%' 
                      }}
                    />
                  </div>
                </div>
              </div>

              <AnimatePresence>
                {isUnlocked && (
                  <motion.div 
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="absolute inset-0 bg-green-500/20 backdrop-blur-md flex flex-col items-center justify-center gap-6"
                  >
                    <motion.div
                      initial={{ scale: 0 }}
                      animate={{ scale: 1 }}
                      transition={{ type: 'spring', damping: 12 }}
                      className="w-32 h-32 bg-white rounded-full flex items-center justify-center text-green-600 shadow-2xl"
                    >
                      <Unlock className="w-16 h-16" />
                    </motion.div>
                    <h2 className="text-5xl font-black uppercase italic tracking-tighter text-white drop-shadow-lg">
                      Door Unlocked
                    </h2>
                    <p className="text-white/80 font-bold tracking-widest">ACCESS GRANTED TO SECTOR 7</p>
                    <button 
                      onClick={resetGame}
                      className="mt-4 px-8 py-3 bg-white text-black font-black uppercase tracking-widest rounded-full hover:bg-zinc-200 transition-colors"
                    >
                      Reset System
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>

        <div className="mt-4 pt-4 border-t border-zinc-800 flex flex-wrap justify-between items-center text-[10px] text-zinc-600 uppercase tracking-widest gap-4">
          <div className="flex gap-6">
            <span>Lat: 34.0522° N</span>
            <span>Lon: 118.2437° W</span>
            <span>Alt: 87m</span>
          </div>
          <div className="flex items-center gap-2">
            <Camera className="w-3 h-3" />
            <span>Optical Sensor Active</span>
          </div>
        </div>
      </div>
    </div>
  );
}


