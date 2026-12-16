// Work on the 16 kHz copy only. Keep quiet consonants around pauses.
const frame=320, framesPerSecond=16000/frame
function prepare(samples){
  const levels=[]
  let peak=0
  for(let i=0;i<samples.length;i+=frame){
    let sum=0
    for(let j=i;j<Math.min(i+frame,samples.length);j++){
      const x=samples[j]
      peak=Math.max(peak,Math.abs(x))
      sum+=x*x
    }
    levels.push(Math.sqrt(sum/frame))
  }
  if(!levels.length||peak<0.0001)return []
  const sorted=levels.slice().sort((a,b)=>a-b)
  const quiet=Math.max(.00005,Math.min(sorted[Math.floor(sorted.length*.95)]*.06,
    Math.max(.0001,sorted[Math.floor(sorted.length*.1)]*2)))
  const gain=Math.min(10,.9/peak)
  if(gain>1)for(let i=0;i<samples.length;i++)samples[i]*=gain
  const chunks=[]
  let start=0,last=-1
  for(let i=0;i<levels.length;i++){
    if(levels[i]<=quiet)continue
    if(last<0)start=Math.max(0,i-15)
    else if(i-last>15 && (i-start>24*framesPerSecond||i-last>2*framesPerSecond)){
      const pad=Math.min(16,Math.floor((i-last-1)/2))
      chunks.push(samples.subarray(start*frame,(last+1+pad)*frame))
      start=i-pad
    }
    last=i
  }
  if(last>=0)chunks.push(samples.subarray(start*frame,(last+16)*frame))
  return chunks
}

export async function transcribe(model,samples){
  const text=[]
  for(const audio of prepare(samples)){
    // When there is no usable pause, Whisper merges overlapping windows.
    const result=await model(audio,{
      language:'russian',task:'transcribe',chunk_length_s:29,stride_length_s:4,
      no_repeat_ngram_size:10
    })
    if(result.text.trim())text.push(result.text.trim())
  }
  return text.join(' ').replace(/\s+/gu,' ')
    .replace(/(^|[^\p{L}\d])(?:вай[ -]?фай|wi[ -]?fi)(?![\p{L}\d])/giu,'$1Wi-Fi')
    .replace(/(^|[^\p{L}\d])(?:1[сc]|один[ -]эс)(?![\p{L}\d])/giu,(_,before)=>before+'1С')
}
