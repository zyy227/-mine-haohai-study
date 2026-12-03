-- 浩海 Study · 署名与隐私改造（2026-12）
-- 在 Supabase SQL Editor 执行。顺序：加列 → 回填昵称 → 演示数据 → 清空存量邮箱 → 收紧列权限
-- 每一步 update 前建议先跑对应 select 确认将影响哪些记录

-- 1) 发布署名快照列（发布时由 /api/items 服务端按登录用户昵称写入）
alter table public.site_items add column if not exists owner_nickname text;

-- 2) 已有内容回填昵称（按 owner_id 关联 profiles；profiles.id = auth 用户 id）
update public.site_items s
   set owner_nickname = p.nickname
  from public.profiles p
 where s.owner_id = p.id
   and coalesce(s.owner_nickname, '') = '';

-- 3) 演示数据：不同署名 + 简短摘要（名字/摘要可按需更换）
-- select id, name, owner_id from public.site_items where name in ('跨文化交流-学生笔记','C语言-学生笔记','跨文化交流学习笔记');
update public.site_items set owner_nickname = '陈曦',
       desc_text = '整理了两校交流的常见话题和表达方式，期末前可以快速过一遍。'
 where name = '跨文化交流-学生笔记';
update public.site_items set owner_nickname = '梁宇',
       desc_text = '指针和结构体部分做了重点标注，例题都附了解法。'
 where name = 'C语言-学生笔记';
update public.site_items set owner_nickname = '王楠'
 where name = '跨文化交流学习笔记';

-- 4) 隐私：清空存量邮箱（内容归属仍靠 owner_id，不影响"谁能编辑"）
update public.site_items set owner_email = null where owner_email is not null;

-- 5) P1：禁止匿名/登录用户读取邮箱列
--    接口已全部改为显式列名，不再依赖 select=*；service_role 不受此权限限制
revoke select (owner_email) on public.site_items from anon, authenticated;