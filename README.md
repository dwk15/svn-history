# SVN History (개인용)

svn-scm(johnstoncode.svn-scm)의 Subversion 탭에 **History+** 뷰를 추가하는 보조 확장.

- 활성 파일의 리비전 목록 표시 (`svn log -v`)
- 리비전 클릭 → 이전 리비전과 diff (svn-scm File History와 동일한 동작)
- 리비전 펼치기 → **그 리비전의 전체 변경 파일 목록** (Eclipse History처럼)
- 변경 파일 클릭 → 해당 파일의 그 리비전 diff
- svn-scm은 건드리지 않음. `svn` CLI만 읽기 전용으로 호출. 런타임 의존성 전체 번들(esbuild).

## 설정

| 키 | 기본값 | 설명 |
|----|--------|------|
| `svnHistory.svnPath` | `svn` | svn 실행 파일 경로 |
| `svnHistory.logLength` | `50` | 한 번에 불러올 리비전 수 |
| `svnHistory.encoding` | `utf8` | diff 내용 디코딩 인코딩 (`cp949` 등) |
