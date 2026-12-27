use crate::Model;

pub mod home;

sloy::routes! {
    pub Route(Model) {
        Home => home,
        // sloy:routes
    }
}
