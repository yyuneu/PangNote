//! 메모 문서에서 목록 화면에 필요한 값을 뽑아낸다.
//!
//! 원본은 Editor JSON이다. 여기에서 만든 값은 원본과 같은 트랜잭션에서 저장하는 파생 데이터다.

use serde_json::{Map, Value};

use super::dates::Date;

/// 미리보기에 담는 최대 글자 수다.
const PREVIEW_CHARS: usize = 120;
/// 검색용 본문에 담는 최대 글자 수다. 아주 긴 메모가 검색을 느리게 하지 않도록 상한을 둔다.
const SEARCH_TEXT_CHARS: usize = 200_000;
/// 캘린더에 보이는 문단 제목의 최대 글자 수다.
const TASK_TITLE_CHARS: usize = 200;

/// 마감일이 있는 문단이다. 캘린더가 메모 ID와 문단 ID로 이 문단을 가리킨다.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TaskEntry {
    pub block_id: String,
    /// 문단의 글자다. 줄바꿈과 연속된 공백은 공백 하나로 바꾼다.
    pub title: String,
    /// `YYYY-MM-DD` 형식이다.
    pub due: String,
    /// 완료 여부다. 체크박스가 아닌 문단은 `None`이다.
    pub checked: Option<bool>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct DocIndex {
    /// 본문의 앞부분이다. 첫 줄과 나머지는 줄바꿈 하나로 나누고, 그 뒤의 줄바꿈과 연속된 공백은 공백 하나로 바꾼다.
    /// 제목이 없는 메모는 목록에서 첫 줄을 이름으로 쓴다.
    pub preview: String,
    /// 완료하지 않은 체크박스 문단의 수다.
    pub open_tasks: i64,
    /// 완료하지 않은 문단의 마감일 가운데 가장 이른 날짜다. `YYYY-MM-DD` 형식이다.
    pub next_due: Option<String>,
    /// 검색에 쓰는 본문 전체의 글자다. 블록 사이와 연속된 공백은 공백 하나로 바꾼다.
    pub text: String,
    /// 마감일과 식별자가 있는 문단이다. 문서에 나오는 순서다. 완료한 문단도 포함한다.
    pub tasks: Vec<TaskEntry>,
}

/// 문서를 한 번 훑어 미리보기, 남은 할 일의 수, 가장 이른 마감일을 구한다.
/// JSON으로 읽을 수 없는 문서는 빈 값으로 처리한다.
pub fn index_doc(doc: &str) -> DocIndex {
    let mut index = DocIndex::default();
    if let Ok(root) = serde_json::from_str::<Value>(doc) {
        let mut texts = Texts {
            preview: Preview {
                split_first_line: true,
                ..Preview::with_limit(PREVIEW_CHARS)
            },
            search: Preview::with_limit(SEARCH_TEXT_CHARS),
        };
        walk(&root, &mut index, &mut texts);
        index.preview = texts.preview.text;
        index.text = texts.search.text;
    }
    index
}

/// 목록의 미리보기에서 이미지가 있는 자리에 적는 글자다.
const IMAGE_MARK: &str = "[이미지]";

/// 미리보기와 검색용 본문을 한 번 훑으며 함께 만든다.
struct Texts {
    preview: Preview,
    search: Preview,
}

impl Texts {
    fn push(&mut self, text: &str) {
        self.preview.push(text);
        self.search.push(text);
    }

    fn separate(&mut self) {
        self.preview.separate();
        self.search.separate();
    }
}

struct Preview {
    text: String,
    chars: usize,
    limit: usize,
    /// 다음 글자 앞에 공백을 넣어야 하는지 여부다.
    pending_space: bool,
    /// 첫 줄이 끝난 자리에 공백 대신 줄바꿈을 넣을지 여부다. 한 번 넣으면 꺼진다.
    split_first_line: bool,
    /// 다음 글자가 새 줄의 글자인지 여부다.
    pending_line: bool,
}

impl Preview {
    fn with_limit(limit: usize) -> Self {
        Self {
            text: String::new(),
            chars: 0,
            limit,
            pending_space: false,
            split_first_line: false,
            pending_line: false,
        }
    }

    fn push(&mut self, text: &str) {
        for ch in text.chars() {
            if self.chars >= self.limit {
                return;
            }
            if ch.is_whitespace() {
                self.pending_space = true;
                self.pending_line |= ch == '\n';
                continue;
            }
            if self.pending_space && !self.text.is_empty() {
                let split = self.split_first_line && self.pending_line;
                self.text.push(if split { '\n' } else { ' ' });
                self.split_first_line &= !split;
                self.chars += 1;
            }
            self.pending_space = false;
            self.pending_line = false;
            self.text.push(ch);
            self.chars += 1;
        }
    }

    fn separate(&mut self) {
        self.pending_space = true;
        self.pending_line = true;
    }
}

fn walk(node: &Value, index: &mut DocIndex, preview: &mut Texts) {
    let Some(object) = node.as_object() else {
        return;
    };
    let kind = object.get("type").and_then(Value::as_str).unwrap_or("");

    match kind {
        "text" => {
            if let Some(text) = object.get("text").and_then(Value::as_str) {
                preview.push(text);
            }
        }
        "hardBreak" => preview.separate(),
        // 파일·폴더 링크는 표시 이름으로 미리보기와 검색에 들어간다.
        "fileLink" => {
            let name = object
                .get("attrs")
                .and_then(|attrs| attrs.get("name"))
                .and_then(Value::as_str)
                .unwrap_or("");
            preview.push(name);
        }
        // 클릭 복사로 만든 글자도 보통 글자처럼 미리보기와 검색에 들어간다.
        "copyChip" => preview.push(copy_text(object)),
        // 이미지는 목록의 미리보기에 자리만 표시한다. 검색하는 글자에는 넣지 않는다.
        "image" => preview.preview.push(IMAGE_MARK),
        "paragraph" => {
            if let Some(attrs) = object.get("attrs") {
                index_paragraph(object, attrs, index);
            }
        }
        _ => {}
    }

    if let Some(children) = object.get("content").and_then(Value::as_array) {
        for child in children {
            walk(child, index, preview);
        }
        // 블록이 끝나면 다음 블록의 글자와 붙지 않게 한다.
        preview.separate();
    }
}

/// 클릭 복사가 담은 글자다.
fn copy_text(node: &Map<String, Value>) -> &str {
    node.get("attrs")
        .and_then(|attrs| attrs.get("text"))
        .and_then(Value::as_str)
        .unwrap_or("")
}

fn index_paragraph(node: &Map<String, Value>, attrs: &Value, index: &mut DocIndex) {
    let checked = attrs.get("checked").and_then(Value::as_bool);
    if checked == Some(false) {
        index.open_tasks += 1;
    }
    let due = attrs.get("due").and_then(Value::as_str);
    // 캘린더는 실제로 있는 날짜와 식별자가 있는 문단만 가리킬 수 있다. 같은 식별자가 또 나오면 처음 것만 쓴다.
    if let Some(due) = due
        && Date::parse(due).is_some()
        && let Some(id) = attrs.get("id").and_then(Value::as_str)
        && !id.is_empty()
        && !index.tasks.iter().any(|task| task.block_id == id)
    {
        index.tasks.push(TaskEntry {
            block_id: id.to_owned(),
            title: paragraph_title(node),
            due: due.to_owned(),
            checked,
        });
    }
    // 완료한 문단의 마감일은 예정된 항목으로 보지 않는다.
    if checked == Some(true) {
        return;
    }
    // 캘린더 색인(위의 tasks)과 같은 기준으로 실제로 있는 날짜만 받는다. 형식만 보면
    // 2026-02-30처럼 없는 날짜가 '예정된 항목' 집계에만 들어가 캘린더와 어긋난다.
    if let Some(due) = due
        && Date::parse(due).is_some()
        && index
            .next_due
            .as_deref()
            .is_none_or(|current| due < current)
    {
        index.next_due = Some(due.to_owned());
    }
}

/// 문단의 글자를 한 줄로 만든다. 파일·폴더 링크는 표시 이름으로 넣는다.
fn paragraph_title(node: &Map<String, Value>) -> String {
    let mut title = Preview::with_limit(TASK_TITLE_CHARS);
    let children = node.get("content").and_then(Value::as_array);
    for child in children.into_iter().flatten() {
        match child.get("type").and_then(Value::as_str) {
            Some("text") => title.push(child.get("text").and_then(Value::as_str).unwrap_or("")),
            Some("hardBreak") => title.separate(),
            Some("copyChip") => title.push(child.as_object().map_or("", copy_text)),
            Some("fileLink") => title.push(
                child
                    .get("attrs")
                    .and_then(|attrs| attrs.get("name"))
                    .and_then(Value::as_str)
                    .unwrap_or(""),
            ),
            _ => {}
        }
    }
    title.text
}

#[cfg(test)]
mod tests {
    use super::*;

    fn paragraph(attrs: &str, text: &str) -> String {
        format!(
            r#"{{"type":"paragraph","attrs":{attrs},"content":[{{"type":"text","text":"{text}"}}]}}"#
        )
    }

    fn doc(blocks: &[String]) -> String {
        format!(r#"{{"type":"doc","content":[{}]}}"#, blocks.join(","))
    }

    #[test]
    fn 미리보기는_첫_줄만_줄바꿈으로_나누고_이어_붙인다() {
        let index = index_doc(&doc(&[
            paragraph(r#"{"checked":null,"due":null}"#, "첫 줄"),
            paragraph(r#"{"checked":null,"due":null}"#, "  둘째\\n줄  "),
        ]));
        assert_eq!(index.preview, "첫 줄\n둘째 줄");
        assert_eq!(index.text, "첫 줄 둘째 줄");
        // 앞의 빈 문단은 첫 줄로 세지 않는다.
        let index = index_doc(&doc(&[
            paragraph(r#"{"checked":null}"#, " "),
            paragraph(r#"{"checked":null}"#, "가 나"),
            paragraph(r#"{"checked":null}"#, "다"),
            paragraph(r#"{"checked":null}"#, "라"),
        ]));
        assert_eq!(index.preview, "가 나\n다 라");
    }

    #[test]
    fn 미리보기는_정해진_글자_수에서_자른다() {
        let long = "가".repeat(500);
        let index = index_doc(&doc(&[paragraph(r#"{"checked":null}"#, &long)]));
        assert_eq!(index.preview.chars().count(), PREVIEW_CHARS);
    }

    #[test]
    fn 줄바꿈_노드에서도_첫_줄을_나눈다() {
        let source = r#"{"type":"doc","content":[{"type":"paragraph","content":[
            {"type":"text","text":"가"},{"type":"hardBreak"},{"type":"text","text":"나"}]}]}"#;
        assert_eq!(index_doc(source).preview, "가\n나");
        assert_eq!(index_doc(source).text, "가 나");
    }

    #[test]
    fn 파일_링크는_표시_이름으로_찾는다() {
        let source = r#"{"type":"doc","content":[{"type":"paragraph","content":[
            {"type":"text","text":"인쇄 데이터: "},
            {"type":"fileLink","attrs":{"path":"D:\\자료\\표지_최종.pdf","name":"표지_최종.pdf","kind":"file"}},
            {"type":"text","text":" 확인"}]}]}"#;
        let index = index_doc(source);
        assert_eq!(index.preview, "인쇄 데이터: 표지_최종.pdf 확인");
        assert_eq!(index.text, "인쇄 데이터: 표지_최종.pdf 확인");
    }

    #[test]
    fn 클릭_복사의_글자도_미리보기와_검색과_할_일_제목에_들어간다() {
        let source = r#"{"type":"doc","content":[{"type":"paragraph","attrs":{"id":"a","checked":false,"due":"2026-12-18"},"content":[
            {"type":"text","text":"코드: "},{"type":"copyChip","attrs":{"text":"PANG-2026"}},{"type":"text","text":" 확인"}]}]}"#;
        let index = index_doc(source);
        assert_eq!(index.preview, "코드: PANG-2026 확인");
        assert_eq!(index.text, "코드: PANG-2026 확인");
        assert_eq!(index.tasks[0].title, "코드: PANG-2026 확인");
    }

    #[test]
    fn 이미지는_미리보기에만_자리를_표시한다() {
        let doc = r#"{"type":"doc","content":[{"type":"paragraph","content":[
            {"type":"text","text":"화면"},{"type":"image","attrs":{"id":"aa","width":10,"height":10}},{"type":"text","text":"설명"}]}]}"#;
        let index = index_doc(doc);
        assert_eq!(index.preview, "화면[이미지]설명");
        assert_eq!(index.text, "화면설명");
    }

    #[test]
    fn 완료하지_않은_체크박스_문단만_센다() {
        let index = index_doc(&doc(&[
            paragraph(r#"{"checked":false}"#, "할 일"),
            paragraph(r#"{"checked":true}"#, "끝난 일"),
            paragraph(r#"{"checked":null}"#, "일반 문단"),
            paragraph(r#"{"checked":false}"#, "또 할 일"),
        ]));
        assert_eq!(index.open_tasks, 2);
    }

    #[test]
    fn 완료하지_않은_문단의_가장_이른_마감일을_고른다() {
        let index = index_doc(&doc(&[
            paragraph(r#"{"checked":false,"due":"2026-12-06"}"#, "가"),
            paragraph(r#"{"checked":true,"due":"2026-11-01"}"#, "나"),
            paragraph(r#"{"checked":null,"due":"2026-12-01"}"#, "다"),
            paragraph(r#"{"checked":null,"due":"잘못된 값"}"#, "라"),
        ]));
        assert_eq!(index.next_due.as_deref(), Some("2026-12-01"));
    }

    #[test]
    fn 마감일과_식별자가_있는_문단을_순서대로_모은다() {
        let source = r#"{"type":"doc","content":[
            {"type":"paragraph","attrs":{"id":"a","checked":false,"due":"2026-12-18"},"content":[
                {"type":"text","text":"콘텐츠  정리"},{"type":"hardBreak"},{"type":"text","text":"둘째 줄"}]},
            {"type":"paragraph","attrs":{"id":"b","checked":true,"due":"2026-12-07"},"content":[{"type":"text","text":"자료 정리"}]},
            {"type":"paragraph","attrs":{"id":"c","checked":null,"due":"2026-12-25"}},
            {"type":"paragraph","attrs":{"id":"d","checked":false,"due":null},"content":[{"type":"text","text":"마감일 없음"}]},
            {"type":"paragraph","attrs":{"checked":false,"due":"2026-12-01"},"content":[{"type":"text","text":"식별자 없음"}]},
            {"type":"paragraph","attrs":{"id":"e","checked":false,"due":"2026-02-30"},"content":[{"type":"text","text":"없는 날짜"}]},
            {"type":"paragraph","attrs":{"id":"a","checked":false,"due":"2026-12-31"},"content":[{"type":"text","text":"같은 식별자"}]}]}"#;
        let index = index_doc(source);
        let found: Vec<_> = index
            .tasks
            .iter()
            .map(|task| {
                (
                    task.block_id.as_str(),
                    task.title.as_str(),
                    task.due.as_str(),
                    task.checked,
                )
            })
            .collect();
        assert_eq!(
            found,
            [
                ("a", "콘텐츠 정리 둘째 줄", "2026-12-18", Some(false)),
                ("b", "자료 정리", "2026-12-07", Some(true)),
                ("c", "", "2026-12-25", None),
            ]
        );
        // 없는 날짜(2026-02-30)는 가장 이르지만 next_due로 고르지 않는다.
        assert_eq!(index.next_due.as_deref(), Some("2026-12-01"));
    }

    #[test]
    fn 검색용_본문은_미리보기보다_길게_모두_담는다() {
        let long = "가".repeat(500);
        let index = index_doc(&doc(&[
            paragraph(r#"{"checked":null}"#, &long),
            paragraph(r#"{"checked":null}"#, "끝 문장"),
        ]));
        assert_eq!(index.preview.chars().count(), PREVIEW_CHARS);
        assert!(index.text.ends_with(" 끝 문장"));
        assert_eq!(index.text.chars().count(), 500 + 1 + 4);
    }

    #[test]
    fn 목록_안의_문단도_찾는다() {
        let source = format!(
            r#"{{"type":"doc","content":[{{"type":"bulletList","content":[{{"type":"listItem","content":[{}]}}]}}]}}"#,
            paragraph(r#"{"checked":false,"due":"2026-12-24"}"#, "목록 안")
        );
        let index = index_doc(&source);
        assert_eq!(index.open_tasks, 1);
        assert_eq!(index.next_due.as_deref(), Some("2026-12-24"));
        assert_eq!(index.preview, "목록 안");
    }

    #[test]
    fn 읽을_수_없는_문서와_형식이_다른_문서는_빈_값이다() {
        assert_eq!(index_doc("{"), DocIndex::default());
        assert_eq!(
            index_doc(r#"{"type":"doc","text":"본문"}"#),
            DocIndex::default()
        );
        assert_eq!(index_doc("[1,2,3]"), DocIndex::default());
    }
}
