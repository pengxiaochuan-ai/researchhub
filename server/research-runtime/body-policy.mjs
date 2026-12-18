export function runtimeBodyKind(method,path,type){
 if(!['POST','PUT','PATCH','DELETE'].includes(method))return'none';
 if(/^application\/json(?:\s*;.*)?$/i.test(type??''))return'json';
 const pathname=String(path).split('?')[0];
 if(method==='POST'&&(['/api/knowledge/docs/import','/api/research-assets/uploads'].includes(pathname)||/^\/api\/sessions\/[A-Za-z0-9_-]{1,160}\/(?:materials|research-data)\/?$/.test(pathname))&&/^multipart\/form-data\s*;\s*boundary=.{1,200}$/i.test(type??''))return'multipart';
 if(method==='POST'&&/^\/api\/sessions\/[A-Za-z0-9_-]{1,160}\/media-uploads\/[A-Fa-f0-9]{8}(?:-[A-Fa-f0-9]{4}){3}-[A-Fa-f0-9]{12}\/chunks\/[0-9]{1,3}$/.test(pathname)&&type==='application/octet-stream')return'chunk';
 return'rejected';
}
