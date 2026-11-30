import React from 'react';
import {safeDiscoverySource} from '../../src/hub-discovery-session.js';
export default function DiscoverySources({evidence=[]}){return <section><h3>来源依据</h3>{evidence.length?<ul>{evidence.map((source,i)=>{const href=safeDiscoverySource(source.url);return <li key={i}>{href?<a href={href} target="_blank" rel="noopener noreferrer">{source.label||'查看来源'}</a>:<span>{source.label||'来源链接暂不可用'}</span>}{source.accessedAt&&<small> · 核验于 {new Date(source.accessedAt).toLocaleDateString('zh-CN')}</small>}</li>;})}</ul>:<p>暂无可展示的来源依据。</p>}</section>;}
