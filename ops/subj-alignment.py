"""Single paired-release preflight. No credentials, private URLs or SQL errors in output."""
import base64,fcntl,gzip,json,os,pathlib,re,shutil,subprocess,tempfile
mode='deleted'
before='9b0c435b9aefbfbd033b6da9a2a90249'
after='9b0c435b9aefbfbd033b6da9a2a90249'
def run(args,data=None):
 p=subprocess.run(args,input=data,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=65)
 if p.returncode:raise ValueError('SUBJ_OP_FAILED')
 return p.stdout.decode().strip()
ops=pathlib.Path('/srv/researchhub/ops')
locks=[]
for name in ('hub-runtime-release.lock','release.lock'):
 fd=os.open(str(ops/name),os.O_WRONLY|os.O_CREAT|os.O_NOFOLLOW,0o600)
 locks.append(fd)
 fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
pair=json.loads((ops/'paired-current.json').read_text())
assert pair['releaseGit']=='45807c33a151e83e6e9eeadfe4226a677d01b8c4' and pair['manifestSha256']=='1aab0dd34561be220ea131d485357f176a9e036d5ca89ac6d86fa74c52eb0032' and pair['components']['backend']['sourceGit']=='45807c33a151e83e6e9eeadfe4226a677d01b8c4' and pair['tag']=='hub-runtime-45807c33-52518741055001'
env=ops/'.env.prod'
assert env.is_file() and not env.is_symlink()
raw=env.read_bytes()
old=b'HUB_SCHEMA_FINGERPRINT='+before.encode()
assert __debug__ and not (env.stat().st_mode & 0o077)
bound=b'HUB_SCHEMA_FINGERPRINT='+(after if mode=='verify' else before).encode()
assert [row for row in raw.splitlines() if row.startswith(b'HUB_SCHEMA_FINGERPRINT=')]==[bound]
cid=run(['docker','ps','-q','--filter','label=com.docker.compose.project=researchhub-backend','--filter','label=com.docker.compose.service=researchhub-api'])
assert re.fullmatch('[0-9a-f]{12,64}',cid)
assert run(['docker','inspect','--format','{{index .Config.Labels "org.opencontainers.image.revision"}}',cid])==pair['components']['backend']['sourceGit']
assert run(['docker','inspect','--format','{{.State.Health.Status}}',cid])=='healthy'
print('SUBJ_CAPACITY',shutil.disk_usage(ops).free,shutil.disk_usage('/var/lib/docker').free)
import hashlib,importlib.util,time
payload=gzip.decompress(base64.b64decode('H4sIAAAAAAAC/41YS2/jyBG++1fQguEmYYrWw086jKOx5RnP2pIhyTPZOF5ti2xJvaZIDtmypQg65DaHANlrbjkEOeSSS4D8ogl2/0WqH3xItmcXGHioZnVVddVXX1WTTqIwZtoiJtjrkITg2B13pgGjE3IWBkM6WmrDOJxoyNpNSPxI4t1YSZVjKbbrCjlr8kOCTjZoqk++PCcRCTwSuJQkv6zJK0iv6RvQwFN+9WIcJNhlNAwS84myMRjxw/mEBKzw6pk1DzM8wAnZZYX9a1ZckPHD0QUNRiSOYhqw7ic/1+QJQ7sTOoox316OfBysq4BIMvIOJ+N0XxB6xHbjecRCkINoJUzDCXjFHP3RfDCc3y7oUN98NNg4Dp+0ZhyHsY66t2/e99HOg7FM90xAj4M84hNGPGQOwmngOeh4UHH36vuDY0yGg+HAq9TrgwMPH+MaPq7U9o4zk4wEOGAOisflh0HZD13slwcVUsPDY68sXyIz9CHKPnFKZ++aZ99oui5f9KmnORoq7cifOyVk24zMmGGUTjY2wCENgpVMsJkwPAInKSSRUTYH4yyeLzY06YI7HDmvAk2P4tAlSWKR4NEwF6kKmy4d2HeyoWKmUyvNpOPAaZSq8XSAtrepJR289OCdfOSLExw/kPicjkjC+CZ3UD86HB4fVg6P3AM8rFf2jiqHg2q9hisVr7YHfw6H1Qo58Gpu/ZhU9isH1QOyt7+/v1fzyH6tDpY2NA0coTFxWSf0113pe2QS9sOngMTCKxxFr0rBOyHjZSgW3hcFy1ywXKvUDqrV6jEy0eV5s9W77H2LDAh/GphC/Kx3t2/6XcjhdaN/cdl62+zcdC5bPVArUGOiD81O97Ld4vtVbhZ+iL2l80Ld6hB+yw1jwoVlnp2APOl8g47kwq78z+K1Rl0CLt6Iha76bRh6bgocdF6pZ32hgERmEYSWeJB+vlHhajTFsYcyRRCiqc8c/IQp015lAh3smUjmCpk4mQeuxmZQdZBDuZXNrC0yI+6UkQ5+uoWNQ6KXus2edtU+a1xpUCwPfe5qOIUCqiWoxH362maUb5ZZ7EeYjZ1o1FcUIyKvjnEX3zu5rk9TEs9XNF01z3qajnZeZKdnab9utBpvm+cq/V0riXzKdMiIYewgQ2t0tWEkrSvcxNYwypFx1ug1rtpvpYQK+5DO2DQmGZWo32dj4j4oz3URV90QYZVS1BNkM6rUy5K0yt5+pYrd+lH50HOr5b0jd1gekAEpHw0rxx4+PCLeENCNXRdc4VXwMldhb0IDEJuy8QcSJ5BhZ9/M6l4+5HShaM/5OvFtb98BkolHOUQQlKQ/h/8BX6H/yNEMDYQO+VJKv/cWDVx/6kF5cF42THRx+fvebacJcW/fNAuFRSaY+g71dtDvyAxPIp8ASSVgxqOQGjxv4QmE+MuPn//3+cef/vPPL3/975fPf//5b//4+V9/+enff9bQDvWsxIci0stHhimpzFmk5zUfyNwucoWlwmfBGoOiRSYZDgH5XOgxfCBomXmGpx5lBVVZ4E1ZODZS+kjEcOASC1IJnJfggU+8fgoKk+F4RJhNPa4ZOpnoUxBvGUXj6yUmsA1lgb1HmoTxvD8D231ecPoYeihvMvwfcJGnb1XNCnQcyA9NXFpW7pZlx7WRak488r/CZkJYX04uOvc0DRt0OmSCIRZPIanPhABz/UcJOhCrvSLGuR3yAnDxoVaT8bQ8o8F8iqR4qRDoLoMyHukFLBs5cu4gFOHXuOF7dRZmlT5NQwZsi1lS4iWe8CftotO+1qLpANCTnk/D2vv2ZStdlSHTmNZugRaoWGyVUjyUpGQ87vOKS7hzvJHBNjH8aBO+aWJlE4LDFWiN1jks5tEEjbD68V2z05QWtqpCBovnmnouFSJQcrbqahn4h00TgBLgEepQrLIXV7EV8waLlDeSI1LlNOmJ5QZfLSkXMy0RMOgjlLRaV8lz1nL3/c4asE+RdtHuaLc3541eU2tfaMzEyEbIUFxULKdCenNmEtnNeaNx1mt3CrwhNjucUSHzaVGLv/riaUxiYueV22r37AUPgI2AUtgwjCcqBCb17AUcNWbJR2iQNmdBLhJGZbQ0p+BIAPyzKrJZlFmaLo7wgEITgVnAXgRhQGzJQsvlMncXRtdk3dshNPlrHMyfO9zu2Hcw4i3NRe4C+TTFfmILvjR5rG1Eg4QECRVpBk8W4l0LTod9+icYDsTv5f0SKtDnHAcqbV5j+cHErwLTygWZe/kswiaeVmAil4SBD5z8KfEaTC4W0ikWZBj4FKwOnqiS5THRDVMSlOcM4XhEcuRmKmn5JBixsbHI+/Hm3S+3m+3tzYwVBI1fhaNVcIjVZaEvXV92uzAKysZeoOm0yRkxAT4PtAWZ0YQltvB2mU8pgTqUtGKcKG+D3wgcW4Jxcmutdr/bbPSeWUub7IvWTK5EhrQwn6yWXW7iY+ey10Srk1hWJyLk+oJfFQqwo16ODImzAjQkErJeCqN7ihOUNj20hhHpdREPFTMCt5/C2ONXQKilIISRY0SDTbSjSzflTVFfuRcahgUDqxdO3sxhONDrNcNioWoOaExmyHiGcYk6lZyZ8wIcRAxk/ck4WJZ8a04I/wkTGxsTRt2sSsQhVYm4YQTRKExv1VrtGKmaT3Mzk6CD9FS3t1fwAUvBTjXP1ln7tqXgkNYDt3PyYsmA1DKbUpxU5K5yX2TPlQJSHvCm4sCwxR/TTMOCyDVfK85cjlP4xV+qjgBQy/LNl+O1m5u4022CqSIUxMoaW+SHL97XsgP8qvrl58r13HTa7YtCjxCiL01wahpLGSWzlbCpN38bh9PomkwGgNkxjVbsLleoJT3yTRz+ANh7dU+BZZrXb+Bu+e7ypuCmbBeJs16mZ2lnmT9vFYBVuW31UC9XQXodnPBG/kIpvN6Ins+80wiKhfTVi2y8la0mMy8qaN0BxdaOOu8KNJVzL60Bri2u79SSthrZBUhC+ZkYVKb8ACWwKoxm/r4grm4CHZj/5egmNCsnuRj1cqyoM5xiq3jBAnftzdVjAU5Wz8RrZXVPpXAr6jUUWReaQdrdjFXbxS7S65/DjNtrnq/vVS0y3br5bG/jqtNsnH+7sn+t6QiiU2xkcpaGq+G50GOn6uIsaIm9en5TiMCLBkdZYq8GA6pvKb55AN8pq8VbMyc4U3x0bQf+3OaH2sxaXIYoIB4L3NLfd9stKF3eDeDM+iJtS0pjOXxAYmAyoWjkN5Elv0YswXF3rBMj/wDHg7f7nfi2eNco/6F/v7O1K66jOgGwJAlc943T7NHe/e7mj95ib5kLcQ1cwhXzmVAkPhX2LxqXVxDlrBaSTz53k5u7q5SPwdj9Yn9ZtMahydWcnsLQfCpXpN5g6vu/MgSA7AjJz44m32umdnkEsk8jM8rO+NGrEBTgAuz7c/7NVX5rUjdU4Di45RALXnYJY8D++p36qsXvdFvQE8ChAKofRjr1AhDwyMGz+vbeOFlu/B9GDu7SWRcAAA=='))

p=subprocess.run(['docker','exec','-i',cid,'node','--input-type=module','-'],input=payload,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=60)
result=json.loads(p.stdout.decode().strip().splitlines()[-1])
assert set(result).issubset({'mode','status','exists','created','logicalDelete','revocations','deletionAudits','stage','code','sqlstate','seat'})
print('SUBJ_FIXTURE',json.dumps(result),flush=True)
assert p.returncode==0 and result.get('mode')==mode and result['status']=='fixture-ok'
assert env.read_bytes()==raw and pair==json.loads((ops/'paired-current.json').read_text())
assert run(['docker','inspect','--format','{{.State.Health.Status}}',cid])=='healthy'
