// AirFit shared server. Run: node server.js  (no installs needed)
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const DB=path.join(__dirname,'data.json'),PORT=process.env.PORT||3000,ADMIN_PW=process.env.ADMIN_PASSWORD||'admin123';
const CATALOG=[{"id": 11, "name": "Travel Buddy IM10R", "price": 1999, "cov": 100, "stock": 15, "desc": "Portable, rechargeable, 10 CFM, 2 W. 1 year warranty."}, {"id": 12, "name": "Breeze IM40", "price": 4999, "cov": 300, "stock": 12, "desc": "Quiet domestic unit, 40 CFM, 12 W. 1 year warranty."}, {"id": 13, "name": "Marvel IM100", "price": 14999, "cov": 800, "stock": 6, "desc": "Heavy duty, powder coated, 100 CFM, 24 W."}, {"id": 14, "name": "Marvel SS IM100", "price": 17999, "cov": 800, "stock": 4, "desc": "Heavy duty, SS 304 stainless steel, 100 CFM, 24 W."}, {"id": 15, "name": "Marvel SS Pro IM200", "price": 29999, "cov": 1600, "stock": 3, "desc": "Heavy duty, stainless steel, 200 CFM, 40 W."}];
let db={products:CATALOG,users:[],orders:[],addrs:{},sessions:{},seq:7};
if(fs.existsSync(DB))db=JSON.parse(fs.readFileSync(DB));
// switch an older data.json to the brochure models, keeping users and orders
if(db.catalog!==2){db.products=CATALOG;db.seq=Math.max(db.seq,16);db.catalog=2}
const save=()=>{fs.writeFileSync(DB+'.tmp',JSON.stringify(db,null,1));fs.renameSync(DB+'.tmp',DB)};
const hash=(s,salt=crypto.randomBytes(16).toString('hex'))=>salt+':'+crypto.scryptSync(s,salt,32).toString('hex');
const match=(s,h)=>hash(s,h.split(':')[0])===h;
const newCode=()=>crypto.randomBytes(5).toString('hex').toUpperCase();
const need=(ok,msg)=>{if(!ok)throw new Error(msg)};
const str=v=>String(v==null?'':v).trim().slice(0,200),num=v=>Math.max(0,Math.floor(+v)||0);
const fails={};
function guard(k){const f=fails[k];need(!f||f.n<5||Date.now()-f.t>600000,'Too many attempts. Try again in 10 minutes')}
function fail(k,msg){const f=fails[k]&&Date.now()-fails[k].t<600000?fails[k]:{n:0};fails[k]={n:f.n+1,t:Date.now()};throw new Error(msg)}
const session=email=>{const t=crypto.randomBytes(24).toString('hex');db.sessions[t]=email;return t};
const find=email=>db.users.find(u=>u.email===email);
const NEXT={Placed:['Confirmed','Cancelled'],Confirmed:['Shipped','Cancelled'],Shipped:['Delivered'],Delivered:[],Cancelled:[]};

const api={
 register(b){const email=str(b.email).toLowerCase(),name=str(b.name),pw=String(b.password||'');
  need(name&&/^\S+@\S+\.\S+$/.test(email),'Enter your name and a valid email');need(pw.length>=6,'Password needs 6+ characters');need(!find(email),'That email is already registered');
  const code=newCode();db.users.push({name,email,pw:hash(pw),code:hash(code)});return{token:session(email),code}},
 login(b){const email=str(b.email).toLowerCase(),pw=String(b.password||'');guard(email);
  if(email==='admin'){if(pw!==ADMIN_PW)fail(email,'Email or password is incorrect')}else{const u=find(email);if(!u||!match(pw,u.pw))fail(email,'Email or password is incorrect')}
  delete fails[email];return{token:session(email)}},
 reset(b){const email=str(b.email).toLowerCase(),pw=String(b.password||''),k='r'+email;guard(k);need(pw.length>=6,'Password needs 6+ characters');
  const u=find(email);if(!u||!match(str(b.code).toUpperCase(),u.code))fail(k,'Email or recovery code is wrong');
  const code=newCode();u.pw=hash(pw);u.code=hash(code);delete fails[k];delete fails[email];
  for(const t in db.sessions)if(db.sessions[t]===email)delete db.sessions[t];return{token:session(email),code}},
 logout(b,me,t){delete db.sessions[t]},
 address(b,me){need(me&&me!=='admin','Log in as a customer');const a={id:Date.now()};for(const k of['name','phone','line','city','state','pin']){a[k]=str(b[k]);need(a[k],'Please fill in all address fields')}
  need(/^[6-9]\d{9}$/.test(a.phone),'Enter a valid 10-digit mobile number');need(/^\d{6}$/.test(a.pin),'Enter a valid 6-digit pincode');(db.addrs[me]=db.addrs[me]||[]).push(a);return{id:a.id}},
 order(b,me){need(me&&me!=='admin','Log in as a customer');const addr=(db.addrs[me]||[]).find(a=>a.id===b.addr);need(addr,'Select or add a delivery address');
  need(['PhonePe','Card','Cash on delivery'].includes(b.method),'Choose a payment method');need(Array.isArray(b.items)&&b.items.length,'Your cart is empty');
  const seen=new Set(),lines=b.items.map(c=>{const p=db.products.find(p=>p.id===c.id),q=num(c.qty);need(p&&q&&!seen.has(c.id)&&p.stock>=q,'Not enough stock for '+(p?p.name:'an item'));seen.add(c.id);return{p,q}});
  const items=lines.map(({p,q})=>{p.stock-=q;return{id:p.id,name:p.name,price:p.price,qty:q}});
  db.orders.push({id:'AF'+(1001+db.orders.length),email:me,customer:find(me).name,items,total:items.reduce((s,i)=>s+i.price*i.qty,0),date:new Date().toLocaleDateString('en-IN'),status:'Placed',addr,method:b.method,ref:str(b.ref)})},
 status(b,me){need(me==='admin','Admins only');const o=db.orders.find(o=>o.id===b.id);need(o&&NEXT[o.status].includes(b.status),'That status change is not allowed. Refresh and try again');
  o.status=b.status;if(b.status==='Cancelled')for(const i of o.items){const p=db.products.find(p=>p.id===i.id);if(p)p.stock+=i.qty}},
 product(b,me){need(me==='admin','Admins only');
  if(b.op==='add'){need(str(b.name)&&num(b.price)&&num(b.cov),'Fill in name, price and coverage');db.products.push({id:db.seq++,name:str(b.name),desc:str(b.desc),price:num(b.price),cov:num(b.cov),stock:num(b.stock)})}
  else if(b.op==='del')db.products=db.products.filter(p=>p.id!==b.id);
  else{const p=db.products.find(p=>p.id===b.id);need(p&&['price','stock'].includes(b.key),'Product not found');p[b.key]=num(b.value)}},
 newcode(b,me){need(me==='admin','Admins only');const u=find(b.email);need(u,'Customer not found');const code=newCode();u.code=hash(code);return{code}}
};
function state(me){const admin=me==='admin',u=me&&!admin&&find(me);
 return{products:db.products,user:admin?{name:'Admin',email:'admin',admin:true}:u?{name:u.name,email:u.email}:null,
  orders:admin?db.orders:u?db.orders.filter(o=>o.email===me):[],users:admin?db.users.map(u=>({name:u.name,email:u.email})):[],addrs:u?db.addrs[me]||[]:[]}}

http.createServer((req,res)=>{
 const send=(c,d,type='application/json')=>{res.writeHead(c,{'Content-Type':type,'Cache-Control':'no-store'});res.end(d)};
 const url=req.url.split('?')[0],token=req.headers['x-token']||'',me=Object.hasOwn(db.sessions,token)?db.sessions[token]:null;
 if(req.method==='GET'){
  if(url==='/'||url==='/index.html')return send(200,fs.readFileSync(path.join(__dirname,'index.html')),'text/html; charset=utf-8');
  if(url==='/api/state')return send(200,JSON.stringify(state(me)));
  return send(404,'{}')}
 let body='';req.on('data',d=>{body+=d;if(body.length>1e5)req.destroy()});
 req.on('end',()=>{try{const a=url.slice(5);need(req.method==='POST'&&url.startsWith('/api/')&&Object.hasOwn(api,a),'Unknown request');
   const out=api[a](JSON.parse(body||'{}'),me,token)||{};save();send(200,JSON.stringify(out))}catch(e){send(400,JSON.stringify({error:e.message}))}});
}).listen(PORT,'0.0.0.0',()=>{console.log('AirFit running: http://localhost:'+PORT);
 for(const n of Object.values(require('os').networkInterfaces()).flat())if(n.family==='IPv4'&&!n.internal)console.log('Other laptops on this Wi-Fi: http://'+n.address+':'+PORT)});
