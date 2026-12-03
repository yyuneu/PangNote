//! 메모 문서에서 목록 화면에 필요한 값을 뽑아낸다.
//!
//! 원본은 Editor JSON이다. 여기에서 만든 값은 원본과 같은 트랜잭션에서 저장하는 파생 데이터다.

use serde_json::Value;

/// 미리보기에 담는 최대 글자 수다.
const PREVIEW_CHARS: usize = 120;
/// 검색용 본문에 담는 최대 글자 수다. 아주 긴 메모가 검색을 느리게 하지 않도록 상한을 둔다.
const SEARCH_TEXT_CHARS: usize = 200_000;

#[derive(Debug, Clone, Default, PartialEq)]
pub struct DocIndex {
    /// 본문의 앞부분이다. 줄바꿈과 연속된 공백은 공백 하나로 바꾼다.
    pub preview: String,
    /// 완료하지 않은 체크박스 문단의 수다.
    pub open_tasks: i64,
    /// 완료하지 않은 문단의 마감일 가운데 가장 이른 날짜다. `YYYY-MM-DD` 형식이다.
    pub next_due: Option<String>,
    /// 검색에 쓰는 본문 전체의 글자다. 블록 사이와 연속된 공백은 공백 하나로 바꾼다.
    pub text: String,
}

/// 문서를 한 번 훑어 미리보기, 남은 할 일의 수, 가장 이른 마감일을 구한다.
/// JSON으로 읽을 수 없는 문서는 빈 값으로 처리한다.
pub fn index_doc(doc: &str) -> DocIndex {
    let mut index = DocIndex::default();
    if let Ok(root) = serde_json::from_str::<Value>(doc) {
        let mut texts = Texts {
            preview: Preview::with_limit(PREVIEW_CHARS),
            search: Preview::with_limit(SEARCH_TEXT_CHARS),
        };
        walk(&root, &mut index, &mut texts);
        index.preview = texts.preview.text;
        index.text = texts.search.text;
    }
    index
}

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
}

impl Preview {
    fn with_limit(limit: usize) -> Self {
        Self {
            text: String::new(),
            chars: 0,
            limit,
            pending_space: false,
        }
    }

    fn push(&mut self, text: &str) {
        for ch in text.chars() {
            if self.chars >= self.limit {
                return;
            }
            if ch.is_whitespace() {
                self.pending_space = true;
                continue;
            }
            if self.pending_space && !self.text.is_empty() {
                self.text.push(' ');
                self.chars += 1;
            }
            self.pending_space = false;
            self.text.push(ch);
            self.chars += 1;
        }
    }

    fn separate(&mut self) {
        self.pending_space = true;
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
        "paragraph" => {
            if let Some(attrs) = object.get("attrs") {
                index_paragraph(attrs, index);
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

fn index_paragraph(attrs: &Value, index: &mut DocIndex) {
    let checked = attrs.get("checked").and_then(Value::as_bool);
    if checked == Some(false) {
        index.open_tasks += 1;
    }
    // 완료한 문단의 마감일은 예정된 항목으로 보지 않는다.
    if checked == Some(true) {
        return;
    }
    if let Some(due) = attrs.get("due").and_then(Value::as_str)
        && is_date(due)
        && index
            .next_due
            .as_deref()
            .is_none_or(|current| due < current)
    {
        index.next_due = Some(due.to_owned());
    }
}

/// `YYYY-MM-DD` 형식인지 확인한다. 이 형식의 문자열은 사전순 비교가 날짜순 비교와 같다.
fn is_date(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() == 10
        && bytes.iter().enumerate().all(|(i, b)| match i {
            4 | 7 => *b == b'-',
            _ => b.is_ascii_digit(),
        })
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
    fn 미리보기는_블록_사이에_공백을_두고_이어_붙인다() {
        let index = index_doc(&doc(&[
            paragraph(r#"{"checked":null,"due":null}"#, "첫 줄"),
            paragraph(r#"{"checked":null,"due":null}"#, "  둘째\\n줄  "),
        ]));
        assert_eq!(index.preview, "첫 줄 둘째 줄");
    }

    #[test]
    fn 미리보기는_정해진_글자_수에서_자른다() {
        let long = "가".repeat(500);
        let index = index_doc(&doc(&[paragraph(r#"{"checked":null}"#, &long)]));
        assert_eq!(index.preview.chars().count(), PREVIEW_CHARS);
    }

    #[test]
    fn 줄바꿈_노드는_공백으로_바꾼다() {
        let source = r#"{"type":"doc","content":[{"type":"paragraph","content":[
            {"type":"text","text":"가"},{"type":"hardBreak"},{"type":"text","text":"나"}]}]}"#;
        assert_eq!(index_doc(source).preview, "가 나");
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
