const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const files = {
  '/':['index.html','text/html; charset=utf-8'],
  '/style.css':['style.css','text/css; charset=utf-8'],
  '/app.js':['app.js','text/javascript; charset=utf-8'],
  '/assets/care-notebook-logo.png':['assets/care-notebook-logo.png','image/png'],
  '/assets/favicon.png':['assets/favicon.png','image/png']
};
const port = Number(process.env.PORT || 4173);
http.createServer((req,res)=>{
  const file = files[req.url];
  if (!Array.isArray(file)) {res.writeHead(404).end();return;}
  fs.readFile(path.join(__dirname,file[0]),(err,data)=>{
    if(err){res.writeHead(500).end();return;}
    res.writeHead(200,{'Content-Type':file[1],'Cache-Control':'no-cache'}).end(data);
  });
}).listen(port,'127.0.0.1',()=>console.log('나의 진료수첩 http://127.0.0.1:'+port));
