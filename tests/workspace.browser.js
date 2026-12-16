(async()=>{
 const $=s=>document.querySelector(s)
 const assert=(cond,msg)=>{if(!cond) throw Error(msg)}
 const requests=[]
 const leaveBlocked=()=>!window.dispatchEvent(new Event('beforeunload',{cancelable:true}))
 assert(leaveBlocked(),'protect even before editing')
 const confirmDialog=window.confirm
 window.confirm=()=>false
 assert(!window.dispatchEvent(new Event('skv-before-logout',{cancelable:true})) && leaveBlocked(),'cancel logout')
 $('#calendarBtn').click()
 assert(calendarDialog.open,'calendar confirmation')
 $('#calendarDialog button').click()
 assert(!calendarDialog.open && leaveBlocked(),'cancel calendar navigation')
 sourceBranchInput.value='test/kalender'
 $('#calendarBtn').click()
 assert(calendarDialog.open && calendarLink.href.endsWith('kalender/index.html?branch=test%2Fkalender') &&
   calendarLink.target==='_blank' && leaveBlocked(),'native calendar link preserves branch and editor')
 calendarDialog.close()
 sourceBranchInput.value='main'
 window.confirm=confirmDialog
 assert($('#nextItem').className===$('#previousItem').className,'matching navigation styles')
 window.fetch=async(url,opts={})=>{
   requests.push([url,opts.body])
   if(url.includes('raw.githubusercontent')) return Response.json([specs[typeSelect.value].template])
   return Response.json({sha:'abc',object:{sha:'abc'},tree:{sha:'abc'}})
 }
 const edit=value=>{
   const input=$('#entries [data-field=text]')
   input.value=value
   input.dispatchEvent(new Event('input',{bubbles:true}))
 }
 for(const type of ['linktree','header-notices']){
   typeSelect.value=type
   typeSelect.dispatchEvent(new Event('change'))
   await loadOnlineBtn.onclick()
   assert(onlineJsonLoaded,loadOnlineBtn.textContent)
   edit(type+' edited')
   assert(document.body.scrollWidth<=innerWidth,'overflow '+document.body.scrollWidth+' '+innerWidth)
 }
 $('#openFiles button[aria-current=false]').click()
 assert($('#entries [data-field=text]').value==='linktree edited','restore')
 edit('')
 $('#reviewBtn').click()
 $('#prepareBtn').click()
 assert(!commitDialog.open&&$('#validationList .err'),'validation')
 assert($('#validationState').textContent==='Fehler','failed validation status')
 edit('linktree edited')
 assert($('#validationState').textContent==='Ungeprüft','edited error status')
 generateBtn.click()
 assert($('#validationState').textContent==='Validiert','check status')
 $('#openFiles button[aria-current=false]').click()
 $('#openFiles button[aria-current=false]').click()
 assert($('#validationState').textContent==='Validiert','restore status')
 $('#reviewBtn').click()
 $('#prepareBtn').click()
 assert(commitDialog.open,validationList.textContent+commitStatus.textContent)
 $('#githubUsernameInput').value='example'
 githubTokenInput.value='test'
 commitForm.requestSubmit()
 await new Promise(resolve=>setTimeout(resolve,200))
 assert(requests.filter(([url])=>url.endsWith('git/commits')).length===1,JSON.stringify(requests)+commitStatus.textContent)
 assert(JSON.parse(requests.find(([url])=>url.endsWith('git/trees'))[1]).tree.length===2,'tree')
 assert($('#draftCount').textContent==='0','dirty')
 const submit = async () => {
   $('#reviewBtn').click()
   $('#reviewFiles input').click()
   $('#prepareBtn').click()
   githubTokenInput.value='test'
   commitForm.requestSubmit()
   await new Promise(resolve=>setTimeout(resolve,200))
 }
 edit('Neue Version')
 $('#openFiles button[aria-current=false]').click()
 edit('Noch offen')
 const api=window.fetch
 window.fetch=async()=>Response.json({}, {status:500})
 await submit()
 assert($('#draftCount').textContent==='2' && commitStatus.classList.contains('is-error'),'retain on error')
 window.fetch=api
 await submit()
 assert($('#draftCount').textContent==='1','partial commit')
 assert(JSON.parse(requests.filter(([url])=>url.endsWith('git/trees')).at(-1)[1]).tree.length===1,'partial tree')
 const issues=[]
 window.fetch=async url=>{
   const spec=specs[typeSelect.value]
   if(typeSelect.value==='archive-galleries') return Response.json({sessions:{48:[
     {eventType:'Lumpenball',title:'Ball',period:'2026-01',folder:'ball',id:'ball'},
     {eventType:'Fasching',title:'Fest',period:'2026-02',folder:'fest',id:'fest'}
   ]}})
   if(typeSelect.value==='ticket-dates') return Response.json({
     publishAt:'2026-09-04T00:00:00+02:00',deleteAt:'2026-11-24T00:00:00+01:00',
     steps:[
       {title:'Vorverkauf',dates:[{datetime:'2026-09-23T18:00',label:'Erster Termin'},{datetime:'2026-09-24T18:00',label:'Zweiter Termin'}]},
       {title:'Abholung',dates:[{datetime:'2026-10-14T15:00',label:'Abholtermin'}]}
     ]
   })
   if(url.includes('home-gallery-texts')) return Response.json([{id:'demo'}])
   return Response.json(spec.documentObject?spec.template:[spec.template])
 }
 for(const type of Object.keys(specs)){
   if(['linktree','header-notices'].includes(type)) continue
   typeSelect.value=type
   typeSelect.dispatchEvent(new Event('change'))
   if(DYNAMIC_FILE_TYPES.has(type)) confirmGalleryBtn.click()
   await loadOnlineBtn.onclick()
   if(type==='archive-galleries'){
     const sessions=$('.list-block[data-field=sessions]')
     sessions.querySelector('.list-toggle-btn').click()
     sessions.querySelector('.open-level').click()
     const galleries=sessions.querySelector('.list-block[data-field=galleries]')
     galleries.querySelector('.list-toggle-btn').click()
     const [ball,fest]=galleries.listContainer.children
     const toolbar=ball.querySelector('.item-toolbar')
     assert(toolbar.offsetWidth && $('#itemNavigation').hidden,'list actions')
     ball.querySelector('.open-level').click()
     assert(!toolbar.offsetWidth && $('#previousItem').disabled && $('#nextItem').offsetWidth,'first row navigation')
     const title=ball.querySelector('[data-sub-field=title]')
     title.value='Lumpenball 2026'
     title.dispatchEvent(new Event('input',{bubbles:true}))
     $('#nextItem').click()
     assert(fest.classList.contains('level-current') && !title.offsetWidth && $('#nextItem').disabled,'next gallery')
     assert($('#itemPosition').textContent==='2 / 2' && $('#editorTrail').textContent.includes('Fasching'),'gallery position')
     $('#previousItem').click()
     assert(title.offsetWidth && title.value==='Lumpenball 2026','restore gallery draft')
     $('#levelBack').click()
     assert(toolbar.offsetWidth && galleries.listContainer.firstElementChild===ball,'list order unchanged')
   }
   if(type==='narrengipfel'){
     const media=$('[data-narrengipfel-path="media"]')
     media.querySelector('summary').click()
     const gallery=$('[data-narrengipfel-path="media.gallery"]')
     assert(gallery.querySelector('.open-level').offsetWidth,'gallery accessible')
     gallery.querySelector('.open-level').click()
     const image=gallery.querySelector('.narrengipfel-list > .editor-level')
     image.querySelector('.open-level').click()
     assert(image.querySelector('input').offsetWidth,'gallery image visible')
     assert(!$('[data-narrengipfel-path="media.hero"] .open-level').offsetWidth,'hero hidden')
     $('#levelBack').click()
     assert(gallery.classList.contains('level-current'),'return to gallery')
     $('#editorTrail button').click()
   }
   if(type==='news'){
     const links=$('.list-block[data-field=links]')
     links.querySelector('.list-toggle-btn').click()
     const add=links.querySelector('.list-block-content > button')
     add.click()
     const first=links.listContainer.lastElementChild
     const url=first.querySelector('[data-sub-field=url]')
     assert(url.offsetWidth>0,'new link visible')
     url.value='https://example.com/first'
     url.dispatchEvent(new Event('input',{bubbles:true}))
     $('#levelBack').click()
     add.click()
     const second=links.listContainer.lastElementChild
     assert(!url.offsetWidth && second.querySelector('[data-sub-field=url]').offsetWidth,'only second link')
     assert(!$('#entries [data-field=title]').offsetWidth,'parent hidden')
     $('#levelBack').click()
     first.querySelector('.open-level').click()
     assert(url.offsetWidth && url.value==='https://example.com/first','reopen first link')
     $('#levelBack').click()
     first.querySelector('.item-toolbar button:last-child').click()
     await Promise.resolve()
     assert(links.classList.contains('level-current') && second.querySelector('.open-level').offsetWidth,'delete returns to list')
     $('#editorTrail button').click()
     assert(!url.offsetWidth && $('#entries [data-field=title]').offsetWidth,'back to news')
     second.querySelector('[data-sub-field=label]').value='Mehr erfahren'
     generateBtn.click()
     const problem=[...validationList.children].find(li=>li.textContent.includes('links') && li.textContent.includes('url'))
     problem.querySelector('button').click()
     assert(second.classList.contains('level-current'),'validation opens affected link')
   }
   if(type==='ticket-dates'){
     const steps=$('.list-block[data-field=steps]')
     steps.querySelector('.list-toggle-btn').click()
     steps.querySelector('.open-level').click()
     const dates=steps.querySelector('.list-block[data-field=dates]')
     dates.querySelector('.list-toggle-btn').click()
     dates.querySelector('.open-level').click()
     dates.querySelector('[data-sub-field=label]').focus()
     assert(document.activeElement.dataset.subField==='label','date field visible')
     assert([...entriesEl.querySelectorAll('[data-sub-field]')].filter(el=>el.offsetWidth).length===2,'only date fields')
     assert($('#editorTrail').textContent.includes('Verkaufsschritte') && $('#editorTrail').textContent.includes('Termine'),'nested path '+$('#editorTrail').textContent)
     generateBtn.click()
     assert($('#validationState').textContent==='Validiert',validationList.textContent)
     $('#levelBack').click()
     const first=dates.listContainer.firstElementChild
     assert(first.querySelector('[aria-label$="nach oben"]').disabled,'upper bound')
     first.querySelector('[aria-label$="nach unten"]').click()
     assert($('#validationState').textContent==='Ungeprüft' && !getOutputJson(),'invalidate on nested move')
     assert(first.querySelector('[aria-label$="nach unten"]').disabled,'lower bound')
     assert(dates.classList.contains('level-current'),'return to dates')
     $('#editorTrail button:nth-child(2)').click()
     assert(steps.classList.contains('level-current'),'jump to steps')
     steps.listContainer.firstElementChild.querySelector('[aria-label$="nach unten"]').click()
     generateBtn.click()
     const output=getOutputJson()
     assert(output.steps[0].title==='Abholung' && output.steps[1].dates[0].label==='Zweiter Termin','nested order')
     assert($('#openFiles [aria-current=true] small').textContent==='Validiert','draft badge')
     dates.querySelector('[data-sub-field=label]').value='Geändert'
     dates.querySelector('[data-sub-field=label]').dispatchEvent(new Event('input',{bubbles:true}))
     assert($('#validationState').textContent==='Ungeprüft','invalidate on edit')
   }
   if(!onlineJsonLoaded) issues.push(type+': '+loadOnlineBtn.textContent)
   if(document.body.scrollWidth>innerWidth) issues.push(type+': '+document.body.scrollWidth)
 }
 assert(!issues.length, JSON.stringify(issues))
 assert(leaveBlocked(),'protect drafts')
 window.confirm=()=>true
 assert(window.dispatchEvent(new Event('skv-before-logout',{cancelable:true})) && !leaveBlocked(),'no second logout prompt')
 window.confirm=confirmDialog
 return 'PASS'
})().then(result=>document.body.textContent='RESULT '+result).catch(e=>document.body.textContent='RESULT '+e.stack)
