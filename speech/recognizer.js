import {env,pipeline} from './runtime/transformers.min.js'
import {transcribe} from './russian.js?v=1'
env.allowLocalModels = true
env.allowRemoteModels = false
env.localModelPath = new URL('./models/',self.location.href).href
env.backends.onnx.wasm.wasmPaths = new URL('./runtime/',self.location.href).href
env.backends.onnx.wasm.numThreads = 1

const params=new URL(location.href).searchParams
// The standalone app loads the worker without a query and expects only start/result.
const withProgress=params.has('v')
const compact=params.has('compact')
const modelId=compact?'Xenova/whisper-tiny':'Xenova/whisper-small'
const parts=new Map()
function split(name,count,size){
  parts.set(env.localModelPath+modelId+'/onnx/'+name+'.onnx',{count,size})
}
if(compact)split('decoder_model_merged_quantized',2,30727765)
else if(params.has('pages')){
  split('encoder_model_quantized',5,92324809)
  split('decoder_model_merged_quantized',8,156780950)
}
const nativeFetch=self.fetch.bind(self)
// Same published files, pinned to the commit containing both models. Only
// static GETs go to GitHub Raw. Keep the Pages URLs as cache keys and fallback.
const raw='https://raw.githubusercontent.com/TheVader999/Ticketreg-web/effc98ba80335e4ee2638653eb9d58fa87e1e08b/'
async function download(url,options){
  const path=new URL(url).pathname
  if(params.has('pages')&&path.startsWith('/Ticketreg-web/speech/')){
    const controller=new AbortController()
    const timeout=setTimeout(()=>controller.abort(),15000)
    try{
      const res=await nativeFetch(raw+path.slice('/Ticketreg-web/'.length),{
        credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal
      })
      if(res.ok&&res.body)return res
    }catch{}finally{clearTimeout(timeout)}
  }
  return nativeFetch(url,options)
}
const cache=withProgress?Promise.resolve().then(()=>caches.open('ticketreg-speech-20261216')).catch(()=>null):null
env.useBrowserCache=false // cache the original pieces, including WASM, below
let bytes=0,last=-1,lastReport=0
function report(size){
  if(!withProgress)return
  bytes+=size
  const percent=Math.min(99,Math.floor(bytes*100/(compact?65223451:273600000)))
  // A single percent can take minutes on a slow connection. Reset the
  // inactivity timer while bytes arrive, even when the number hasn't changed.
  const now=performance.now()
  if(percent!==last||now-lastReport>=5000){
    lastReport=now
    last=percent
    self.postMessage({type:'progress',percent})
  }
}
async function asset(url,options) {
  const store=await cache
  const hit=await store?.match(url).catch(()=>null)
  const response=hit||await download(url,options)
  if(!response.ok||!response.body)return response
  const reader=response.body.getReader()
  const stream=new ReadableStream({
    async pull(controller){
      const {done,value}=await reader.read()
      if(done){controller.close();return}
      report(value.byteLength)
      controller.enqueue(value)
    },
    cancel(reason){return reader.cancel(reason)}
  })
  const headers=new Headers(response.headers)
  if(url.endsWith('.wasm'))headers.set('Content-Type','application/wasm')
  const result=new Response(stream,{headers})
  if(store&&!hit)store.put(url,result.clone()).catch(()=>{})
  return result
}
self.fetch=async(input,options)=>{
  const url=new URL(input.url||input,location.href).href
  if(parts.has(url)){
    // Read one piece per stream at a time to limit memory use on phones.
    const {count,size}=parts.get(url)
    let index=0,reader,received=0
    return new Response(new ReadableStream({
      async pull(controller){
        while(reader||index<count){
          if(!reader){
            const part=await asset(url+'.'+index++,options)
            if(!part.ok||!part.body)throw Error('Missing model data')
            reader=part.body.getReader()
          }
          const {value,done}=await reader.read()
          if(!done){received+=value.byteLength;controller.enqueue(value);return}
          reader=null
        }
        if(received!==size)throw Error('Incomplete model data')
        controller.close()
      },
      cancel(reason){return reader?.cancel(reason)}
    }),{headers:{'Content-Type':'application/octet-stream','Content-Length':String(size)}})
  }
  if(withProgress&&(url.startsWith(env.localModelPath)||url.endsWith('.wasm')))return asset(url,options)
  return nativeFetch(input,options)
}

let loading
self.onmessage=async({data})=>{
  try {
    loading??=pipeline('automatic-speech-recognition',modelId,{dtype:'q8',device:'wasm'}).then(model=>{
      if(withProgress)self.postMessage({type:'ready'})
      return model
    })
    const model=await loading
    if(data==='prepare')return
    self.postMessage({type:'start'})
    self.postMessage({type:'result',text:await transcribe(model,data)})
  }catch{self.postMessage({type:'error'})}
}
