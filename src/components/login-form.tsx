"use client";

import { useId, useState } from "react";
import { useFormStatus } from "react-dom";
import { ArrowRight } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { CaretRight } from "@phosphor-icons/react/dist/csr/CaretRight";
import { Check } from "@phosphor-icons/react/dist/csr/Check";
import { Eye } from "@phosphor-icons/react/dist/csr/Eye";
import { EyeSlash } from "@phosphor-icons/react/dist/csr/EyeSlash";
import { WarningCircle } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { loginAction } from "@/app/login/actions";

const DEMOS = [
  { role: "管理员", account: "13800000000", password: "jndx123456" },
  { role: "教师", account: "13900000001", password: "jndx123456" },
  { role: "学生", account: "2023010001", password: "010001" },
];

export interface LoginFormProps { msg: string | null; lockedSecs: number }

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button className="login-submit" type="submit" disabled={pending} aria-busy={pending}>
      <span>{pending ? "正在登录…" : "登录"}</span>
      <ArrowRight size={22} aria-hidden="true" />
    </button>
  );
}

export function LoginForm({ msg, lockedSecs }: LoginFormProps) {
  const [account, setAccount] = useState("");
  const [password, setPassword] = useState("");
  const [reveal, setReveal] = useState(false);
  const [selected, setSelected] = useState("");
  const uid = useId();

  return (
    <div className="login-form-shell" data-login-enter>
      <h2>欢迎登录</h2>
      <p className="login-form-intro">学生用学号，教师与管理员用手机号</p>
      <form action={loginAction} className="login-form" aria-label="账号登录">
        {msg && (
          <div role="alert" id={`${uid}-error`} className="login-error">
            <WarningCircle size={19} aria-hidden="true" />
            <span>{msg}{lockedSecs > 0 && `（${lockedSecs} 秒后可重试）`}</span>
          </div>
        )}
        <div className="login-field">
          <label htmlFor={`${uid}-account`}>账号</label>
          <input id={`${uid}-account`} name="loginName" placeholder="学号 / 手机号"
            autoComplete="username" required value={account}
            aria-describedby={msg ? `${uid}-error` : undefined}
            aria-invalid={msg ? true : undefined}
            onChange={(e) => { setAccount(e.target.value); setSelected(""); }} />
        </div>
        <div className="login-field">
          <label htmlFor={`${uid}-password`}>密码</label>
          <div className="login-password-wrap">
            <input id={`${uid}-password`} name="password" type={reveal ? "text" : "password"}
              placeholder="请输入密码" autoComplete="current-password" required value={password}
              aria-describedby={`${uid}-hint ${uid}-initial-password${msg ? ` ${uid}-error` : ""}`}
              aria-invalid={msg ? true : undefined}
              onChange={(e) => { setPassword(e.target.value); setSelected(""); }} />
            <button type="button" className="login-password-toggle" onClick={() => setReveal((v) => !v)}
              aria-label={reveal ? "隐藏密码" : "显示密码"} aria-pressed={reveal}>
              {reveal ? <EyeSlash size={21} /> : <Eye size={21} />}
            </button>
          </div>
        </div>
        <SubmitButton />
      </form>
      <p className="login-password-hint" id={`${uid}-hint`}>首次登录建议在「设置」中修改密码</p>
      <span className="sr-only" id={`${uid}-initial-password`}>学生初始密码为学号后六位</span>
      <div className="login-demos">
        <p className="login-demos-heading">演示账号 <span>· 点一下填入</span></p>
        <div className="login-demo-list">
          {DEMOS.map((d) => (
            <button key={d.role} type="button" className="login-demo" aria-pressed={selected === d.role}
              onClick={() => { setAccount(d.account); setPassword(d.password); setSelected(d.role); }}>
              <span className="login-demo-role">{d.role}</span>
              <span className="login-demo-value">{d.account}<span className="login-demo-slash"> / </span>{d.password}</span>
              {selected === d.role ? <Check size={16} aria-hidden="true" /> : <CaretRight size={16} aria-hidden="true" />}
            </button>
          ))}
        </div>
        <span className="sr-only" role="status">{selected ? `已填入${selected}演示账号` : ""}</span>
      </div>
    </div>
  );
}
