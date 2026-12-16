import {env,pipeline} from './runtime/transformers.min.js'
env.allowLocalModels = true
env.allowRemoteModels = false
env.localModelPath = new URL('./models/',self.location.href).href
env.backends.onnx.wasm.wasmPaths = new URL('./runtime/',self.location.href).href
env.backends.onnx.wasm.numThreads = 1

// Keep the compact Russian-capable model and runtime on the same host as the page.
// The decoder is split to fit the per-file limit of the original hosting service.
const compact=new URL(location.href).searchParams.has('compact')
const modelId=compact?'Xenova/whisper-tiny':'Xenova/whisper-small'
const decoder=new URL('./models/Xenova/whisper-tiny/onnx/decoder_model_merged_quantized.onnx',location.href).href
const nativeFetch=self.fetch.bind(self)
const cache=Promise.resolve().then(()=>caches.open('ticketreg-speech-20261216')).catch(()=>null)
env.useBrowserCache=false // cache the original pieces, including WASM, below
let bytes=0,last=-1
function report(size){
  bytes+=size
  const percent=Math.min(99,Math.floor(bytes*100/(compact?65223451:273600000)))
  if(percent!==last)self.postMessage({type:'progress',percent:last=percent})
}
async function asset(url,options) {
  const store=await cache
  const hit=await store?.match(url).catch(()=>null)
  const response=hit||await nativeFetch(url,options)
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
  if(url===decoder){
    const parts=await Promise.all([0,1].map(i=>asset(url+'.'+i,options)))
    if(parts.some(p=>!p.ok))throw Error('Decoder unavailable')
    const readers=parts.map(p=>p.body.getReader())
    return new Response(new ReadableStream({
      async pull(controller){
        while(readers.length){
          const {value,done}=await readers[0].read()
          if(!done){controller.enqueue(value);return}
          readers.shift()
        }
        controller.close()
      }
    }),{headers:{'Content-Type':'application/octet-stream','Content-Length':'30727765'}})
  }
  if(url.startsWith(env.localModelPath)||url.endsWith('.wasm'))return asset(url,options)
  return nativeFetch(input,options)
}

let loading
self.onmessage=async({data})=>{
  try {
    loading??=pipeline('automatic-speech-recognition',modelId,{dtype:'q8',device:'wasm'}).then(model=>{
      self.postMessage({type:'ready'})
      return model
    })
    const model=await loading
    if(data==='prepare')return
    self.postMessage({type:'start'})
    const result=await model(data,{language:'russian',task:'transcribe',chunk_length_s:25,stride_length_s:4,num_beams:1})
    self.postMessage({type:'result',text:result.text.trim()})
  }catch{self.postMessage({type:'error'})}
}
