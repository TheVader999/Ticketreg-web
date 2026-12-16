self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()))
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))
self.addEventListener('push',e=>{
  const {ticket,id,kind}=e.data.json()
  const title=(kind==='new'?'Новая заявка №':'Изменена заявка №')+ticket
  e.waitUntil(self.registration.showNotification(title,{
    tag:'ticketreg-'+id,icon:new URL('mark.svg',self.registration.scope).href,data:{ticket},
    body:'Откройте кабинет администратора, чтобы посмотреть заявку.'
  }))
})
self.addEventListener('notificationclick', event=>{
  event.notification.close()
  event.waitUntil((async()=>{
    const url=new URL('admin/#ticket-'+event.notification.data.ticket,self.registration.scope)
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true})
    const panel=windows.find(w=>new URL(w.url).pathname===url.pathname)
    if(!panel)return self.clients.openWindow(url.href)
    await panel.focus()
    panel.postMessage({ticket:event.notification.data.ticket})
  })())
})
