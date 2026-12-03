import test from 'node:test';
import assert from 'node:assert/strict';
import { automaticFftCapture,detectSpectrumPeaks } from '../lib/fft-quality';
import { computeSpectrum } from '../lib/waveform-analysis';
import { maximumFftDepth } from '../lib/fft-sampling';
import { formatEngineering } from '../lib/engineering';

test('automatic FFT plans one maximum-depth coherent record inside time and memory limits',()=>{
 const x=Array.from({length:8192},(_,i)=>i*.005/8192),values=x.map(t=>2*Math.sin(2*Math.PI*1000*t));
 const request=automaticFftCapture(x,[{id:'v',name:'V(out)',unit:'V',quantity:'voltage',values}])!;
 assert.equal(request.fftLength,262144);assert(request.recordDuration>.5);assert(request.recordDuration+request.settleDuration<=10);assert(Math.abs(request.recordDuration*1000-Math.round(request.recordDuration*1000))<.01);
 const bandwidthLimited=automaticFftCapture(x,Array.from({length:8},(_,i)=>({id:String(i),name:String(i),unit:'V',quantity:'voltage' as const,values})))!;
 assert.equal(bandwidthLimited.fftLength,131072);
 assert.equal(bandwidthLimited.recordDuration,request.recordDuration);
 assert.equal(request.fftLength/request.recordDuration,2*bandwidthLimited.fftLength/bandwidthLimited.recordDuration);
 assert.equal(maximumFftDepth(7),262144);
 const startup=automaticFftCapture(x,[{id:'v',name:'V(out)',unit:'V',quantity:'voltage',values:values.map((v,i)=>v+4*Math.exp(-x[i]/.0001))}])!;
 assert(startup.settleDuration>.019);assert(Math.abs(startup.recordDuration*1000-Math.round(startup.recordDuration*1000))<.01);
 const bounded=automaticFftCapture(x,[{id:'v',name:'V(out)',unit:'V',quantity:'voltage',values}],1.999)!;assert(bounded.recordDuration+bounded.settleDuration<=1.999);assert.equal(bounded.fftLength,262144);
 const many=automaticFftCapture(x,Array.from({length:32},(_,i)=>({id:String(i),name:String(i),unit:'V',quantity:'voltage' as const,values})))!;
 assert.equal(many.fftLength,32768);assert((many.fftLength*33)<=2097152);
});
test('FFT peak finder reports measured tone frequencies and amplitudes without promoting window skirts',()=>{
 const n=16384,dt=1/16384,x=Array.from({length:n},(_,i)=>i*dt),v=x.map(t=>2*Math.sin(2*Math.PI*100*t)+.5*Math.sin(2*Math.PI*350*t));
 const s=computeSpectrum(x,v,{length:n,window:'blackman-harris',removeDc:true}),peaks=detectSpectrumPeaks(s.frequencies,s.amplitudes,8,'blackman-harris');
 assert.equal(peaks[0].frequency,100);assert.equal(peaks[1].frequency,350);assert(Math.abs(peaks[0].amplitude-2)<.001);assert(Math.abs(peaks[1].amplitude-.5)<.001);assert.equal(peaks.length,2);
 assert.deepEqual(detectSpectrumPeaks([0,1,2],[10,0,0]),[]);
 assert.equal(detectSpectrumPeaks([0,1,2],[100,.001,0])[0].frequency,1);
 assert.equal(detectSpectrumPeaks([0,1,2],[0,.1,1])[0].frequency,2);
});

test('automatic FFT keeps measured weak high-frequency tones inside the acquisition band', () => {
  const sampleRate = 1638400;
  const time = Array.from({ length: 8192 }, (_, i) => i / sampleRate);
  const signal = (t: number) => Math.sin(2 * Math.PI * 1000 * t) + .01 * Math.sin(2 * Math.PI * 300000 * t);
  const request = automaticFftCapture(time, [{ id: 'v', name: 'V(out)', unit: 'V', quantity: 'voltage', values: time.map(signal) }])!;
  const acquiredRate = request.fftLength / request.recordDuration;
  assert.ok(acquiredRate >= sampleRate * .999);
  const acquiredTime = Array.from({ length: request.fftLength }, (_, i) => request.settleDuration + i / acquiredRate);
  const spectrum = computeSpectrum(acquiredTime, acquiredTime.map(signal), { length: request.fftLength, window: 'blackman-harris', removeDc: true });
  const peaks = detectSpectrumPeaks(spectrum.frequencies, spectrum.amplitudes, 8, 'blackman-harris');
  const weak = peaks.find(peak => Math.abs(peak.frequency - 300000) <= spectrum.binWidth / 2)!;
  assert.ok(weak && Math.abs(weak.decibels - (-40)) < 1);
});

test('automatic FFT keeps the preview bandwidth for an aperiodic signal', () => {
  const sampleRate = 8192;
  const time = Array.from({ length: 1024 }, (_, i) => i / sampleRate);
  const values = time.map(t => t > .02 && t < .03 ? 1 : 0);
  const request = automaticFftCapture(time, [{ id: 'v', name: 'V(out)', unit: 'V', quantity: 'voltage', values }])!;
  assert.equal(request.settleDuration, 0);
  assert.ok(request.fftLength / request.recordDuration >= sampleRate);
});

test('window-aware detection keeps resolved close tones and excludes leakage from a single off-bin tone', () => {
  const length = 8192;
  const time = Array.from({ length }, (_, i) => i / length);
  const closeTones = time.map(t => Math.sin(2 * Math.PI * 100 * t) + .05 * Math.sin(2 * Math.PI * 102 * t));
  const rectangular = computeSpectrum(time, closeTones, { length, window: 'rectangular', removeDc: true });
  assert.deepEqual(detectSpectrumPeaks(rectangular.frequencies, rectangular.amplitudes).map(peak => peak.frequency), [100, 102]);
  const offBin = time.map(t => Math.sin(2 * Math.PI * 100.37 * t));
  for (const window of ['rectangular', 'hann', 'hamming', 'blackman', 'blackman-harris'] as const) {
    const spectrum = computeSpectrum(time, offBin, { length, window, removeDc: true });
    assert.deepEqual(detectSpectrumPeaks(spectrum.frequencies, spectrum.amplitudes, 8, window).map(peak => peak.frequency), [100], window);
  }
});

test('peak markers exclude windowed DC and retain independently measured ripple', () => {
  const length = 131072;
  const time = Array.from({ length }, (_, i) => i / length);
  for (const removeDc of [false, true]) {
    const spectrum = computeSpectrum(time, time.map(() => 1.8), { length, window: 'blackman-harris', removeDc });
    assert.deepEqual(detectSpectrumPeaks(spectrum.frequencies, spectrum.amplitudes, 8, 'blackman-harris'), []);
  }
  const withRipple = computeSpectrum(time, time.map(t => 1.8 + .002 * Math.sin(2 * Math.PI * 128 * t)), { length, window: 'blackman-harris', removeDc: false });
  assert.deepEqual(detectSpectrumPeaks(withRipple.frequencies, withRipple.amplitudes, 8, 'blackman-harris').map(peak => peak.frequency), [128]);
});

test('automatic FFT does not recapture an entirely steady DC record', () => {
  const time = Array.from({ length: 8192 }, (_, i) => i / 8192);
  const values = time.map(() => 5);
  assert.equal(automaticFftCapture(time, [{ id: 'dc', name: '5 V', unit: 'V', quantity: 'voltage', values }]), null);
});

test('fractional logarithmic magnitudes use decimal dB labels', () => {
  assert.equal(formatEngineering(0.523, 'dB'), '0.523 dB');
  assert.equal(formatEngineering(-0.049, 'dB'), '-0.049 dB');
  assert.equal(formatEngineering(0, 'dB'), '0 dB');
});
