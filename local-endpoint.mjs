import {isIP} from 'node:net';

// Host labels are literal. DNS resolution is deliberately outside this decision.
export function localOpenAiEndpoint(value) {
 if(typeof value!=='string'||!/^https?:\/\//i.test(value)||/[\\\s]/.test(value))return null;
 let url;
 try{url=new URL(value)}catch{return null}
 if(url.username||url.password||url.search||url.hash)return null;
 const authority=value.slice(value.indexOf('://')+3).split('/')[0];
 if(authority.includes('@')||authority.includes('%'))return null;
 const rawHost=authority.startsWith('[')?authority.slice(1,authority.indexOf(']')):authority.split(':')[0];
 const host=url.hostname.toLowerCase().replace(/^\[|\]$/g,'');
 const version=isIP(rawHost);
 const [a,b]=host.split('.').map(Number);
 const local=rawHost.toLowerCase()==='localhost'||version===4&&(
  a===127||a===10||a===172&&b>=16&&b<=31||a===192&&b===168
 )||version===6&&(host==='::1'||/^f[cd][0-9a-f]{2}:/.test(host)||/^fe[89ab][0-9a-f]:/.test(host));
 return local?url.href.replace(/\/+$/,''):null;
}
