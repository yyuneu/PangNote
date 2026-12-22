# MSIX 패키지와 릴리스 노트를 Microsoft Store에 제출한다. release.yml의 store 작업이 부른다.
# msstore가 로그인되어 있어야 하고, 스토어에 이미 게시된 앱이어야 한다. 첫 제출은 Partner Center에서 직접 한다.
param(
  [Parameter(Mandatory)][string]$ProductId,
  [Parameter(Mandatory)][string]$Package,
  [Parameter(Mandatory)][string]$Notes
)
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

function Assert-Done([string]$step) {
  if ($LASTEXITCODE -ne 0) { throw "$step 실패 ($LASTEXITCODE)" }
}

# 패키지를 먼저 올린다. 이 명령이 쓰던 초안을 지우고 새로 만들기 때문이다.
msstore publish $Package -id $ProductId --noCommit
Assert-Done "패키지 올리기"

$json = msstore submission get $ProductId
Assert-Done "제출 정보 읽기"
$submission = ($json -join "`n") | ConvertFrom-Json -Depth 100
$text = (Get-Content $Notes -Raw -Encoding utf8).Trim()
# 릴리스 노트는 한국어로 쓴다. 다른 언어의 등록 정보에는 고정한 영어 문구를 넣는다.
foreach ($listing in $submission.Listings.PSObject.Properties) {
  $value = if ($listing.Name -like "ko*") { $text } else { "New features, improvements, and bug fixes." }
  $listing.Value.BaseListing | Add-Member -NotePropertyName ReleaseNotes -NotePropertyValue $value -Force
}
$file = Join-Path ([IO.Path]::GetTempPath()) "submission.json"
$submission | ConvertTo-Json -Depth 100 | Set-Content $file -Encoding utf8
msstore submission update $ProductId $file | Out-Null
Assert-Done "릴리스 노트 넣기"

msstore submission publish $ProductId
Assert-Done "제출"
