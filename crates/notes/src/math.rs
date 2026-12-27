//! Bounded arithmetic expressions. Never passes user text to a JS evaluator.
use std::collections::BTreeMap;

struct Parser<'a> {
    source: std::iter::Peekable<std::str::Chars<'a>>,
    vars: &'a BTreeMap<String, f64>,
}
impl Parser<'_> {
    fn take(&mut self, c: char) -> bool {
        self.source.next_if_eq(&c).is_some()
    }
    fn number(&mut self) -> Option<f64> {
        let mut s = String::new();
        while let Some(c) = self.source.next_if(|c| c.is_ascii_digit() || *c == '.') {
            s.push(c);
        }
        s.parse().ok()
    }
    fn expression(&mut self, min: u8, depth: u8) -> Option<f64> {
        if depth > 32 {
            return None;
        }
        let mut a = match self.source.peek()? {
            '(' => {
                self.source.next();
                let v = self.expression(0, depth + 1)?;
                if !self.take(')') {
                    return None;
                }
                v
            }
            '-' => {
                self.source.next();
                -self.expression(5, depth + 1)?
            }
            '+' => {
                self.source.next();
                self.expression(5, depth + 1)?
            }
            ch if ch.is_alphabetic() => {
                let mut name = String::new();
                while let Some(c) = self.source.next_if(|c| c.is_alphanumeric() || *c == '_') {
                    name.push(c)
                }
                if self.take('(') {
                    let x = self.expression(0, depth + 1)?;
                    if !self.take(')') {
                        return None;
                    }
                    match name.as_str() {
                        "sqrt" => x.sqrt(),
                        "abs" => x.abs(),
                        "sin" => x.sin(),
                        "cos" => x.cos(),
                        "tan" => x.tan(),
                        "ln" => x.ln(),
                        "log" => x.log10(),
                        "exp" => x.exp(),
                        "round" => x.round(),
                        _ => return None,
                    }
                } else {
                    *self.vars.get(&name)?
                }
            }
            _ => self.number()?,
        };
        if self.take('%') {
            a /= 100.;
        }
        while let Some(&c) = self.source.peek() {
            let (left, right) = match c {
                '+' | '-' => (1, 2),
                '*' | '/' => (3, 4),
                '^' => (6, 5),
                _ => break,
            };
            if left < min {
                break;
            }
            self.source.next();
            let b = self.expression(right, depth + 1)?;
            a = match c {
                '+' => a + b,
                '-' => a - b,
                '*' => a * b,
                '/' => a / b,
                '^' => a.powf(b),
                _ => unreachable!(),
            };
        }
        a.is_finite().then_some(a)
    }
}

pub fn calculate(lines: Vec<String>) -> Vec<Option<f64>> {
    let mut vars = BTreeMap::from([
        ("pi".into(), std::f64::consts::PI),
        ("π".into(), std::f64::consts::PI),
        ("e".into(), std::f64::consts::E),
    ]);
    lines
        .iter()
        .map(|line| {
            if line.len() > 512 || !line.contains('=') {
                return None;
            }
            let normalized = line
                .to_lowercase()
                .replace(char::is_whitespace, "")
                .replace(',', ".")
                .replace(['×', '·'], "*")
                .replace('÷', "/")
                .replace('−', "-")
                .replace('√', "sqrt");
            let input = normalized.strip_suffix('=').unwrap_or(&normalized);
            let (name, expr) = match input.split_once('=') {
                Some((name, expr))
                    if name.starts_with(char::is_alphabetic)
                        && name.chars().all(|c| c.is_alphanumeric() || c == '_') =>
                {
                    (Some(name), expr)
                }
                Some(_) => return None,
                None => (None, input),
            };
            let mut parser = Parser {
                source: expr.chars().peekable(),
                vars: &vars,
            };
            let result = parser.expression(0, 0)?;
            if parser.source.next().is_some() {
                return None;
            }
            if let Some(name) = name {
                vars.insert(name.to_owned(), result);
            }
            normalized.ends_with('=').then_some(result)
        })
        .collect()
}

#[test]
fn handles_precedence_variables_and_bad_input() {
    let data = [
        "цена = 2,5",
        "цена × (3 + 1) =",
        "3^2^2=",
        "-2^2=",
        "200*15%=",
        "1/0=",
        "q+2=",
        "√(9)=",
        "((((((2=",
    ];
    assert_eq!(
        calculate(data.map(String::from).to_vec()),
        [
            None,
            Some(10.),
            Some(81.),
            Some(-4.),
            Some(30.),
            None,
            None,
            Some(3.),
            None
        ]
    );
}
